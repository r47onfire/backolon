import json
import glob
import pathlib
import itertools

path = str(pathlib.Path(__file__).parent.parent / "website/docs/*.json")
files = glob.glob(path, recursive=True)

for file in files:
    with open(file) as f:
        data = json.load(f)
    for i, cell in enumerate(data["cells"]):
        if cell["cell_type"] != "markdown":
            continue
        text = "".join(cell["source"])
        paragraphs = text.split("\n\n")
        paragraphs = [x.replace("\n", " ") + "\n" for x in paragraphs]
        cell["source"] = list(itertools.chain.from_iterable(
            [*p.splitlines(True), "\n"] for p in paragraphs))
    with open(file, "w") as f:
        json.dump(data, f, indent=4)
