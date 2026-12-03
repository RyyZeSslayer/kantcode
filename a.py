import pyarrow.parquet as pq
import json

appeals = pq.read_table("appeals.parquet").to_pylist()
with open("appeals.json", "w", encoding="utf-8") as f:
    json.dump(appeals, f, ensure_ascii=False, indent=2)