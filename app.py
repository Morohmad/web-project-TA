#import library
from flask import Flask, render_template, request, jsonify, Response
import pandas as pd
import numpy as np
import joblib
import os
from sklearn.decomposition import PCA

app = Flask(__name__)

# LOAD MODEL & SCALER
MODEL_PATH  = r"web-project-TA\kmeans_model.pkl"
SCALER_PATH = r"web-project-TA\scaler.pkl"

kmeans = None
scaler = None

if os.path.exists(MODEL_PATH) and os.path.exists(SCALER_PATH):
    kmeans  = joblib.load(MODEL_PATH)
    scaler = joblib.load(SCALER_PATH)
else:
    print("PERINGATAN: kmeans_model.pkl / scaler.pkl belum ditemukan.")

# FIXED CONFIG
DEFAULT_FEATURES = ["pesawat", "penumpang", "bagasi"]
USE_LOG1P = True 

# IN-MEMORY STORAGE (penyimpanan sementara)
DATA_CACHE = pd.DataFrame(columns=[
    "provinsi", "nama_bandara", "tahun",
    "pesawat", "penumpang", "bagasi",
    "cluster_index", "kode_cluster", "cluster_label",
    "pc1", "pc2"
])

LAST_RESULTS = []

# CLUSTER LABELING
def build_cluster_mapping(kmeans_model):
    fallback_kode = {0: 0, 1: 1, 2: 2}
    fallback_text = {1: "Rendah", 0: "Menengah", 2: "Tinggi"}

    if kmeans_model is None or not hasattr(kmeans_model, "cluster_centers_"):
        return fallback_kode, fallback_text

    centers = np.array(kmeans_model.cluster_centers_)
    if centers.ndim != 2 or centers.shape[0] != 3:
        return fallback_kode, fallback_text

    score = centers.sum(axis=1)
    order = np.argsort(score) 

    idx_to_kode = {
        int(order[0]): 1, 
        int(order[1]): 0,
        int(order[2]): 2 
    }
    
    idx_to_text = {
        int(order[0]): "Rendah",
        int(order[1]): "Menengah",
        int(order[2]): "Tinggi"
    }
    
    return idx_to_kode, idx_to_text

cluster_index_to_kode, cluster_index_to_text = build_cluster_mapping(kmeans)

# HELPERS
# baca upload file
def read_uploaded_file(file_storage):
    fname = (file_storage.filename or "").lower()
    if fname.endswith(".csv"):
        return pd.read_csv(file_storage)
    if fname.endswith((".xlsx", ".xls")):
        return pd.read_excel(file_storage)
    raise ValueError("Format file harus .csv, .xlsx, atau .xls.")

# cek kolom wajib
def ensure_required_columns(df):
    required_cols = ["provinsi", "nama_bandara", "tahun"] + DEFAULT_FEATURES
    missing = [c for c in required_cols if c not in df.columns]
    if missing:
        raise ValueError(f"Kolom wajib tidak ada: {', '.join(missing)}")

# membersihkan & mengubah numerik
def clean_numeric_series(s: pd.Series) -> pd.Series:
    return pd.to_numeric(
        s.astype(str).str.replace(",", "", regex=False).str.strip(),
        errors="coerce"
    )

# respon download csv
def csv_response(df: pd.DataFrame, filename: str):
    csv_str = df.to_csv(index=False, encoding="utf-8-sig")
    return Response(
        csv_str,
        mimetype="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

# ROUTES
@app.route("/")
def index():
    provinsi_list = sorted(DATA_CACHE["provinsi"].dropna().unique().tolist()) if not DATA_CACHE.empty else []
    return render_template("index.html", provinsi_list=provinsi_list)

@app.route("/api/provinsi")
def get_provinsi():
    if DATA_CACHE.empty: return jsonify([])
    return jsonify(sorted(DATA_CACHE["provinsi"].dropna().unique().tolist()))

@app.route("/api/bandara")
def get_bandara():
    provinsi = request.args.get("provinsi")
    if not provinsi or DATA_CACHE.empty: return jsonify([])
    df = DATA_CACHE[DATA_CACHE["provinsi"] == provinsi]
    return jsonify(sorted(df["nama_bandara"].dropna().unique().tolist()))

@app.route("/api/cluster-transition")
def cluster_transition():
    provinsi = request.args.get("provinsi")
    nama_bandara = request.args.get("nama_bandara")
    if not provinsi or not nama_bandara or DATA_CACHE.empty:
        return jsonify([])

    df = DATA_CACHE[(DATA_CACHE["provinsi"] == provinsi) & (DATA_CACHE["nama_bandara"] == nama_bandara)].copy()
    df["tahun"] = pd.to_numeric(df["tahun"], errors="coerce")
    df = df.dropna(subset=["tahun", "kode_cluster"]).sort_values("tahun")
    
    out = [{"tahun": int(r["tahun"]), "cluster": int(r["kode_cluster"])} for _, r in df.iterrows()]
    return jsonify(out)

# prediksi file
@app.route("/api/predict_file", methods=["POST"])
def predict_file():
    global DATA_CACHE, LAST_RESULTS

    if kmeans is None or scaler is None:
        return jsonify({"error": "Model/Scaler belum siap."}), 500
    if "file" not in request.files:
        return jsonify({"error": "File tidak ditemukan."}), 400

    try:
        df = read_uploaded_file(request.files["file"])
        ensure_required_columns(df)

        df["provinsi"] = df["provinsi"].astype(str).str.strip()
        df["nama_bandara"] = df["nama_bandara"].astype(str).str.strip()
        df["tahun"] = clean_numeric_series(df["tahun"])

        for col in DEFAULT_FEATURES:
            df[col] = clean_numeric_series(df[col]).fillna(0)
            if USE_LOG1P:
                df[col] = df[col].clip(lower=0)

        df = df.dropna(subset=["tahun"])
        if df.empty:
            return jsonify({"error": "Data valid kosong."}), 400

        # Transform
        X_input = np.log1p(df[DEFAULT_FEATURES]) if USE_LOG1P else df[DEFAULT_FEATURES]
        X_scaled = scaler.transform(X_input)

        cluster_idx = kmeans.predict(X_scaled).astype(int)

        # PCA untuk visualisasi
        pcs = PCA(n_components=2).fit_transform(X_scaled)

        df_result = df.copy()
        df_result["cluster_index"] = cluster_idx
        df_result["kode_cluster"] = df_result["cluster_index"].map(cluster_index_to_kode)
        df_result["cluster_label"] = df_result["cluster_index"].map(cluster_index_to_text)
        df_result["pc1"] = pcs[:, 0]
        df_result["pc2"] = pcs[:, 1]

        LAST_RESULTS = df_result.to_dict(orient="records")

        DATA_CACHE = pd.concat([DATA_CACHE, df_result], ignore_index=True)
        DATA_CACHE.drop_duplicates(
            subset=["provinsi", "nama_bandara", "tahun"],
            keep="last",
            inplace=True
        )

        return jsonify({"results": LAST_RESULTS})

    except Exception as e:
        return jsonify({"error": str(e)}), 400

# simpan hasil
@app.route("/api/commit_file", methods=["POST"])
def commit_file():
    return jsonify({"status": "ok"})

# reset data
@app.route("/api/reset_file", methods=["POST"])
def reset_file():
    global DATA_CACHE, LAST_RESULTS
    DATA_CACHE = DATA_CACHE.iloc[0:0].copy()
    LAST_RESULTS = []
    return jsonify({"status": "ok"})

# DOWNLOAD ROUTES
@app.route("/download/cluster_results.csv")
def download_cluster_results():
    df = pd.DataFrame(LAST_RESULTS) if LAST_RESULTS else DATA_CACHE.copy()
    
    if df.empty:
        return jsonify({"error": "Belum ada data."}), 400
    
    kolom_dihapus = ["cluster_index", "pc1", "pc2"]
    df_clean = df.drop(columns=kolom_dihapus, errors="ignore")
    
    return csv_response(df_clean, "hasil_cluster.csv")

@app.route("/download/cluster_transitions.csv")
def download_cluster_transitions():
    if DATA_CACHE.empty:
        return jsonify({"error": "Belum ada data."}), 400
    df = DATA_CACHE.copy()
    df = df.dropna(subset=["provinsi", "nama_bandara", "tahun", "kode_cluster"])
    wide = df.pivot_table(index=["provinsi", "nama_bandara"], columns="tahun", values="kode_cluster", aggfunc="last").reset_index()
    return csv_response(wide, "pola_cluster_per_tahun.csv")

if __name__ == "__main__":
    app.run(debug=True)