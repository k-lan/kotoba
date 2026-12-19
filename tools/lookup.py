import html
import json
import re
import sqlite3
import sys
from functools import lru_cache
from pathlib import Path

kanji = re.compile(r'[一-龯々]')
mark = re.compile(r'\[([^\];]*)(?:;([^\]]*))?\]')
kana = re.compile(r'[ぁ-ゖァ-ヺー]+')

def plain(value):
    text = re.sub(r'<br\s*/?>', '\n', value, flags=re.I)
    return html.unescape(re.sub('<[^>]*>', ' ', text)).strip()

def split(value):
    text = re.sub(r'\{([^}]*)\}', r' \1 ', plain(value))
    return re.findall(r'\n|(?:\[[^\]]*\]|[^\s\[])+', text)

def annotated(token):
    surface = mark.sub('', token)
    reading = surface
    form = surface
    pitch = ''
    tag = mark.search(token)
    if tag:
        stem, _, base = tag[1].partition(',')
        prefix = token[:tag.start()]
        suffix = mark.sub('', token[tag.end():])
        if stem and kana.fullmatch(stem):
            reading = stem + suffix
        if base and kana.fullmatch(base) and (not stem or base.startswith(stem)):
            form = prefix + base[len(stem):] if stem else base
            reading = base
        pitch = tag[2] or ''
    return surface,form,reading,pitch

def build(notes, words, db):
    particles = {
        'は':'topic marker', 'が':'subject marker · but', 'か':'question marker · or',
        'に':'to · at · in · on', 'で':'at · by · with', 'を':'object marker',
        'と':'and · with · quotation marker', 'も':'also · even', 'へ':'toward',
        'の':'possessive marker · nominalizer', 'ね':'seeks agreement', 'よ':'adds emphasis',
        'だ':'to be', 'ない':'not · nonexistent', 'や':'and · among others',
        'な':'adjectival linker · sentence-ending emphasis', 'て':'connective form',
        'ん':'explanatory の · nasal sound', 'た':'past or completed action',
        'から':'from · because', 'やっぱ':'as expected · after all',
    }
    common = set(r[0] for r in db.execute("SELECT kid FROM KNP WHERE text IN ('ichi1','news1','spec1','gai1')"))
    accents = {}
    clips = {}
    def sound(row):
        names = re.findall(r'\[sound:([^\]]+)\]', row[6])
        return names[0] if len(names)==1 else ''
    for row in notes.values():
        for tok in split(row[0])+split(row[2]):
            _,form,reading,pitch = annotated(tok)
            if pitch:
                accents.setdefault((form,reading),pitch)
        targets = split(row[2])
        if len(targets)==1 and sound(row):
            _,form,reading,_ = annotated(targets[0])
            clips.setdefault((form,reading),sound(row))

    @lru_cache(None)
    def lookup(form,reading):
        if not re.search(r'[一-龯々ぁ-ゖァ-ヺ]',form):
            return '', ''
        if form in particles and reading == form:
            return reading, particles[form]
        if kanji.search(form):
            query = 'SELECT k.idseq,k.text,k.id FROM Kanji j JOIN Kana k USING(idseq) WHERE j.text=?'
        else:
            query = 'SELECT idseq,text,id FROM Kana WHERE text=?'
        entries = sorted(db.execute(query,(form,)),key=lambda row:row[2] not in common)
        if not kana.fullmatch(reading):
            reading = entries[0][1] if len(set(r for _,r,_ in entries))==1 else ''
        if not reading:
            return '', ''
        for seq,r,_ in entries:
            if r != reading:
                continue
            glosses = db.execute("""SELECT g.text FROM Sense s JOIN SenseGloss g INDEXED BY SenseGloss_sid ON g.sid=s.ID
                WHERE s.idseq=? AND g.lang='eng' ORDER BY s.ID,g.rowid LIMIT 4""",(seq,)).fetchall()
            if glosses:
                return reading, ' · '.join(g[0] for g in glosses)
        return reading, ''

    def detail(surface,form,reading,pitch,clip=''):
        reading,gloss = lookup(form,reading)
        key = (form,reading)
        return [surface, reading, pitch or accents.get(key,''), gloss,
                clip or clips.get(key,''), form if form != surface else '']

    for key,row in notes.items():
        target = split(row[2])
        def token(t):
            surface,form,reading,pitch = annotated(t)
            if not re.search(r'[一-龯々ぁ-ゖァ-ヺ]',surface):
                return surface
            clip = sound(row) if len(target)==1 and annotated(target[0])[1:3]==(form,reading) else ''
            return detail(surface,form,reading,pitch,clip)
        yield [key, [list(map(token,split(row[0]))),list(map(token,target))]]
    for i,word in enumerate(words):
        term = word['dictForm']
        yield ['migaku:'+str(i), detail(term,term,word['secondary'] or term,'')]

if __name__ == '__main__':
    notes,words,dictionary,destination = map(Path,sys.argv[1:])
    database = sqlite3.connect(dictionary.resolve().as_uri()+'?mode=ro',uri=True)
    data = list(build(json.loads(notes.read_text()),json.loads(words.read_text()),database))
    destination.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')))
