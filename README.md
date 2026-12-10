# OSZTV Felkészülés

Egyszerű, bejelentkezés nélküli gyakorlóalkalmazás a szoftverfejlesztői OSZTV korábbi feladataihoz. A kérdések, tesztek és módosítások helyi SQLite-adatbázisba kerülnek.

## Indítás

Szükséges: Node.js 22.5 vagy újabb.

```powershell
npm start
```

Nyisd meg a `http://localhost:3000` címet. Az első indításkor az alkalmazás létrehozza a `data/osztv.sqlite` adatbázist, és betölti a feldolgozott kérdéseket.

## Funkciók

- Év szerinti és vegyes gyakorlótesztek.
- Minden indításnál kevert kérdéssorrend és új válaszsorrend.
- Kérdések szerkesztése, hozzáadása és törlése a Kérdéskezelőben.
- Tesztek összeállítása év vagy a teljes kérdésbank alapján.
- JSON- és CSV-fájl importálása új tesztként.
- Világos és sötét téma.
- Helyes válaszok és az ábrák forrása a megosztott PDF-dokumentumok.

## JSON import példa

```json
{
  "title": "Saját frontend teszt",
  "year": 2026,
  "questions": [
    {
      "question": "Melyik HTML elem jelöl hivatkozást?",
      "category": "Frontend programozás",
      "options": [
        { "key": "a", "text": "<a>" },
        { "key": "b", "text": "<p>" },
        { "key": "c", "text": "<div>" },
        { "key": "d", "text": "<main>" }
      ],
      "answer": ["a"]
    }
  ]
}
```

CSV-nél a fejléc: `question,options,answer,year,category`. A válaszlehetőségeket `|`, a helyes betűjeleket vessző választja el.

## Források

A kiinduló kérdésbank a projektmappába tett tíz megoldás-PDF-ből készült. A program a dokumentumokban megjelölt helyes válaszokat és releváns ábrákat használja. A 2021-es évhez nem volt megosztott PDF.

A kész kérdésbank és adatbázis benne van a projektben, ezért a futtatáshoz Python nem kell. Az eredeti PDF-ek újbóli feldolgozásához telepítsd a PyMuPDF csomagot (`python -m pip install pymupdf`), majd futtasd: `python -X utf8 extract_exam.py`.
