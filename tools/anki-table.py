import base64
import json
import sqlite3
import sys
from pathlib import Path

path, table = sys.argv[1:]
if table not in {"fields", "templates", "notetypes", "decks", "deck_config", "tags", "config"}:
    raise ValueError("Unsupported Anki metadata table")

db = sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro&immutable=1", uri=True)
db.execute("PRAGMA trusted_schema=OFF")
db.create_collation("unicase", lambda a, b: (a.casefold() > b.casefold()) - (a.casefold() < b.casefold()))
db.row_factory = sqlite3.Row
for row in db.execute("SELECT * FROM " + table + " NOT INDEXED"):
    values = {}
    for key, value in dict(row).items():
        if isinstance(value, bytes):
            value = {"base64": base64.b64encode(value).decode("ascii")}
        elif isinstance(value, int):
            value = str(value)
        values[key] = value
    print(json.dumps(values))
db.close()
