# NO-sandbox

Ett virtuellt NO-labb för elever. Här kan man testa saker med ljus och ljud direkt i webbläsaren, utan att något kan gå sönder.

**Webbplats:** https://fijiwasser.github.io/no-sandbox/

## Vad finns här?

### Ljus (`ljus.html`)
- **Rak linje**: allt står på en optisk axel med linjal i cm, som på en optisk bänk i skolan.
- **Fritt bord**: ljuset kan gå åt alla håll.
- Laser, lampa, plan spegel, inåt- och utåtbuktad spegel, halvspegel, linser, glasbit, prisma (vitt ljus delas upp i regnbågens färger), halvrund glasbit (totalreflektion), färgfilter och skärm.
- Visar in- och utvinklar mot normalen när man klickar på en sak.

### Ljud (`ljud.html`)
- **Se ljudet**: luftpartiklar och en våg som går framåt. Man kan ändra tonhöjd och ljudstyrka, höra tonen, byta medium (luft, vatten, stål) och spela två toner för att höra svävning.
- **Vågor som sprids**: vågor i 2D som studsar mot väggar och kan förstärka eller släcka ut varandra. Det finns färdiga försök som två ljud, smal öppning och två öppningar.

### För alla
- 10 språk: svenska (standard), engelska, arabiska, somaliska, ukrainska, persiska, tigrinja, spanska, polska och turkiska. Arabiska och persiska visas från höger till vänster.
- Tre teman: *Labbljus* (ljusa menyer, mörkt labbord), *Ljust* och *Mörkt*.
- Knappen **Förklaringar** visar eller döljer enkla förklaringar.
- **Fråga AI**: en chatt som kan förklara vad som händer och, om man tillåter det, ändra i labbet. Den är avstängd tills den kopplas in (se nedan).

## Köra lokalt

Det behövs inga verktyg. Öppna `index.html` i webbläsaren, eller starta en liten server:

```
python -m http.server 8000
```

och gå till http://localhost:8000.

## Filer

```
index.html, ljus.html, ljud.html   sidorna
css/style.css                      utseende och teman
js/app.js                          tema, språkval, förklaringar
js/i18n.js                         översättningssystemet
js/lang/*.js                       ett språk per fil
js/light.js                        ljuslabbet (strålföljning)
js/sound.js                        ljudlabbet (ljud + vågsimulering)
js/ai.js                           AI-chatten och kopplingen till labbet
js/config.js                       inställningar (AI-adress)
```

## Lägga till ett språk

1. Kopiera `js/lang/en.js` till t.ex. `js/lang/fi.js` och översätt texterna.
2. Lägg till språkkoden i listan `order` i `js/i18n.js`.
3. Lägg till `<script src="js/lang/fi.js"></script>` i de tre HTML-filerna.

Texter som saknas visas på engelska. Översättningarna är maskinöversatta och bör kollas av någon som talar språket.

## Koppla in AI-hjälpen

En API-nyckel får **aldrig** ligga i den här koden, eftersom allt på GitHub Pages är offentligt. AI:n kopplas in via en liten server (en proxy) som håller nyckeln hemlig:

1. Skapa en proxy (till exempel en Cloudflare Worker) som tar emot `POST` med JSON `{ system, messages, tools }`, lägger till modell, `max_tokens` och API-nyckeln, skickar vidare till Claude Messages API och returnerar svaret som det är.
2. Sätt en gräns för hur mycket den får användas, så att det inte blir dyrt.
3. Skriv proxyns adress i `js/config.js` under `ai.endpoint`.

Labbsidorna ger AI:n verktyg (`NO.lab.tools`) för att läsa och ändra labbet. Den får bara ändra om eleven har kryssat i "AI:n får ändra i labbet".

## Fler områden

Startsidan har platser för fler NO-områden (el, krafter och rörelse, kemi). Ett nytt labb blir en ny HTML-sida med en egen JS-fil som sätter `NO.lab`, så fungerar AI-hjälpen där också.
