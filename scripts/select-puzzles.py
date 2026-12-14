import csv, io, json, random, sys, urllib.request, zstandard
THEMES = ["hangingPiece","fork","pin","skewer","discoveredAttack","mateIn1","mateIn2","backRankMate",
          "defensiveMove","trappedPiece","deflection","attraction","sacrifice","advancedPawn","promotion",
          "opening","middlegame","endgame","rookEndgame","pawnEndgame","quietMove","capturingDefender","exposedKing","kingsideAttack"]
BANDS = [(600,1000),(1000,1300),(1300,1600),(1600,2000)]
PER = 70  # per theme per band, keep reservoir
res = {(t,b): [] for t in THEMES for b in range(len(BANDS))}
seen = {(t,b): 0 for t in THEMES for b in range(len(BANDS))}
random.seed(7)
resp = open("puzzles.csv.zst", "rb")
reader = io.TextIOWrapper(zstandard.ZstdDecompressor().stream_reader(resp), encoding="utf-8")
n = 0
for row in csv.DictReader(reader):
    n += 1
    if n % 500000 == 0: print(n, file=sys.stderr, flush=True)
    r = int(row["Rating"])
    if r < 600 or r >= 2000 or int(row["Popularity"]) < 85 or int(row["NbPlays"]) < 800 or int(row["RatingDeviation"]) > 90: continue
    if len(row["Moves"].split()) > 8: continue
    b = next(i for i,(lo,hi) in enumerate(BANDS) if lo <= r < hi)
    themes = row["Themes"].split()
    rec = [row["PuzzleId"], row["FEN"], row["Moves"], r, row["Themes"], row["OpeningTags"].split(" ")[0] if row["OpeningTags"] else ""]
    for t in themes:
        k = (t,b)
        if k not in res: continue
        seen[k] += 1
        if len(res[k]) < PER: res[k].append(rec)
        else:
            j = random.randrange(seen[k])
            if j < PER: res[k][j] = rec
out = {}
for recs in res.values():
    for rec in recs: out[rec[0]] = rec
json.dump(sorted(out.values(), key=lambda x: x[3]), open("puzzles.json","w"), separators=(",",":"))
print("rows", n, "selected", len(out), file=sys.stderr)
