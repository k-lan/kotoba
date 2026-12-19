"""Analyze UTF-8 JSON lines locally with SudachiDict Core."""
import json
import re
import sys
from importlib.metadata import version

from sudachipy import dictionary, tokenizer

engine = dictionary.Dictionary().tokenizer()
model = "sudachi-" + version("sudachipy") + "/core-" + version("sudachidict_core")
annotation = re.compile(r"\[(?:[^\]\n]*;[^\]\n]*|[ぁ-ゖァ-ヺー]+(?:,[ぁ-ゖァ-ヺー]+)?)\]")
kana = str.maketrans({i: i - 96 for i in range(ord("ァ"), ord("ヶ") + 1)})


def clean(text):
    text = annotation.sub("", text).replace("{", "").replace("}", "")
    return re.sub(r"(?<=[ぁ-んァ-ヶ一-龯]) +(?=[ぁ-んァ-ヶ一-龯])", "", text).strip()


def token(m):
    surface = m.surface()
    lemma = m.dictionary_form()
    pos, _, _, _, group, form = m.part_of_speech()
    reading = m.reading_form().translate(kana)
    if pos in ("空白", "補助記号", "記号") or m.is_oov():
        return [surface, "", surface, pos, "", ""]
    stem = 0
    for a, b in zip(surface, lemma):
        if a != b:
            break
        stem += 1
    ending, suffix = surface[stem:], lemma[stem:]
    base = ""
    if surface == lemma:
        base = reading
    elif stem and reading.endswith(ending) and re.fullmatch("[ぁ-ゖ]*", ending + suffix):
        base = reading[:len(reading)-len(ending)] + suffix
    elif re.fullmatch("[ぁ-ゖ]+", lemma):
        base = lemma
    return [surface, reading, lemma, pos, "" if form == "*" else form.split("-")[0], base]


patterns = [
    ("わけではない", "部分否定", r"(?:わけ|訳)(?:では|じゃ)(?:ない|なかった|ありません)"),
    ("わけにはいかない", "制約", r"(?:わけ|訳)には(?:い|行)か(?:ない|なかった)"),
    ("かもしれない", "可能性", r"かも(?:しれ|知れ)(?:ない|ません|なかった)"),
    ("なければならない", "義務", r"なければ(?:ならない|なりません)"),
    ("ようになる", "変化", r"ように(?:なる|なった|なります|なって)"),
    ("ことになる", "決定", r"ことに(?:なる|なった|なります|なって)"),
    ("てしまう", "完了・後悔", r"(?:[てで]しま(?:う|った|って|いました)|(?:ちゃ|じゃ)(?:う|った|って))"),
    ("ている", "継続・状態", r"[てで](?:いる|いた|います|いました|いない|いなかった|る|た)"),
    ("ておく", "準備", r"[てで]お(?:く|いた|いて)"),
    ("てみる", "試行", r"[てで]み(?:る|た|て|ます|ました)"),
    ("てもいい", "許可", r"[てで]も(?:いい|良い)"),
    ("ということ", "内容", r"という(?:こと|事)"),
    ("といえば", "話題", r"と(?:い|言)えば"),
    ("にとって", "立場", "にとって"),
    ("について", "話題", "について"),
    ("に対して", "対象", "に対して"),
    ("しかない", "限定", r"しか(?:ない|なかった|ありません)"),
]


def grammar(tokens):
    found = []
    for i, (surface, _, lemma, pos, _, _) in enumerate(tokens):
        if pos == "助動詞" and lemma in ("れる", "られる", "せる", "させる"):
            role = "使役" if lemma in ("せる", "させる") else "受身・可能・自発・尊敬の候補"
            found.append([surface, lemma, role, i, i+1])
        if surface in ("て", "で") and (not i or pos != "助詞" or tokens[i-1][3] not in ("動詞", "助動詞", "形容詞")):
            continue
        for name, role, regex in patterns:
            match = re.match(regex, "".join(t[0] for t in tokens[i:i+10]))
            if not match:
                continue
            end, length = i, 0
            while length < match.end():
                length += len(tokens[end][0])
                end += 1
            if length == match.end():
                found.append([match[0], name, role, i, end])
                break
    return found


def analyze(row):
    text = clean(row["sentence"])
    tokens = [token(m) for m in engine.tokenize(text, tokenizer.Tokenizer.SplitMode.B)]
    return {"id": row["id"], "model": model, "tokens": tokens, "grammar": grammar(tokens)}


if __name__ == "__main__":
    for line in sys.stdin:
        print(json.dumps(analyze(json.loads(line)), ensure_ascii=False, separators=(",", ":")))
