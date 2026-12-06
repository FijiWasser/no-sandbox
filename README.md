# NO-sandbox

Ett virtuellt NO-labb för elever. Här kan man testa saker med ljus och ljud direkt i webbläsaren, utan att något kan gå sönder.

**Webbplats:** https://fijiwasser.github.io/no-sandbox/

## Vad finns här?

### Ljus (`ljus.html`)
- **Rak linje**: allt står på en optisk axel med linjal i cm, som på en optisk bänk i skolan.
- **Fritt bord**: ljuset kan gå åt alla håll.
- Laser, lampa, plan spegel, inåt- och utåtbuktad spegel, halvspegel, linser, glasbit, prisma (vitt ljus delas upp i regnbågens färger), halvrund glasbit (totalreflektion), färgfilter och skärm.
- Visar in- och utvinklar mot normalen när man klickar på en sak.
- Allt kan placeras fritt (även på "Rak linje"). Bordet är 200 × 100 cm och ljuset stannar vid kanten. Man kan zooma ut tills hela bordet syns (100 %) och zooma in till 800 %. Dra in saker från listan, zooma med scrollhjulet eller två fingrar. Vänster musknapp flyttar bara saker; vyn flyttas med höger musknapp, mittenknappen eller mellanslag + dra. Har man klickat på en sak ändrar scrollen sakens storlek. Det finns en verktygsrad vid saken (vrid, större/mindre, kopiera, ta bort), papperskorg, "Ta bort allt" och Ångra (Ctrl+Z).
- **Autojustering** (under Inställningar): rättar mjukt in en sak i höjd med lampan/lasern eller den optiska axeln när man flyttar den långsamt nära, ungefär som stödlinjer i PowerPoint. Drar man lite till släpper den.

### Ljud (`ljud.html`)
- **Se ljudet**: luftpartiklar och en våg som går framåt. Man kan ändra tonhöjd och ljudstyrka, höra tonen, byta medium (luft, vatten, stål) och spela två toner för att höra svävning.
- **Vågor som sprids**: ett ljudbord (4 × 2 m) som fungerar som ljusbordet. Man drar ut högtalare, linjehögtalare (raka vågor), väggar, dämpmaterial, en ljudspegel (parabolisk) och mikrofoner som visar ljudnivå och vågform. Man kan rita egna väggar och välja öppna kanter eller ett rum. Färdiga försök: två ljud, studs mot vägg, smal öppning, två öppningar, ljudspegel och ljud som tar ut varandra.

### För alla
- 10 språk: svenska (standard), engelska, arabiska, somaliska, ukrainska, persiska, tigrinja, spanska, polska och turkiska. Arabiska och persiska visas från höger till vänster.
- Tre teman: *Labbljus* (ljusa menyer, mörkt labbord), *Ljust* och *Mörkt*.
- Knappen **Förklaringar** visar eller döljer enkla förklaringar.
- **Fråga AI**: en chatt som kan förklara vad som händer och, om man tillåter det, ändra i labbet. Den är avstängd tills den kopplas in (se nedan).

## Språk och begrepp

Alla komponenter och fenomen heter det de heter i fysiken (konkav spegel, stråldelare, refraktion, normal, gränsvinkel, dispersion, förtätning/förtunning, interferens, diffraktion, dopplereffekt), med storheter och beteckningar som f, λ, n och v = f · λ. Förklaringarna är korta men korrekta, eftersom det är just begreppen eleverna ska lära sig.

## Fysiken

Labben ska vara så nära verkligheten som möjligt:

- **Brytning** följer Snells lag. Hur mycket ljus som reflekteras i en glasyta räknas med Fresnels ekvationer (ca 4 % när ljuset träffar rakt på). Totalreflektion sker vid den riktiga gränsvinkeln (41,2° för glas).
- **Färgspridning (dispersion)** räknas med Sellmeier-ekvationen och publicerade koefficienter för kronglas (SCHOTT N-BK7), flintglas (SCHOTT SF11), kvartsglas, vatten (20 °C) och diamant. Brytningsindex och Abbe-tal stämmer med glaskatalogerna på fyra decimaler. Plexiglas använder en Cauchy-anpassning till nd = 1,4905 och Abbe-tal 57,4. Uppmätt minsta deviation i ett 60°-prisma av flintglas: 65,32° (rött 650 nm), 67,64° (grönt 532 nm), 74,17° (violett 405 nm), exakt som teorin.
- **Färger** följer det mänskliga färgseendet: varje våglängd räknas om med CIE 1931-kurvorna (analytisk anpassning av Wyman, Sloan & Shirley 2013) till sRGB. Vitt ljus består av dagsljusspektrumet CIE D65 i 16 våglängder (400–700 nm). Ljuset adderas linjärt (som riktigt ljus) och omvandlas först i slutet till skärmens ljusstyrka, så rött + grönt blir gult och rött + grönt + blått blir vitt. Natriumgult (589 nm) ser orangegult ut, precis som i verkligheten.
- **Färgfilter** har mjuka kanter (transmission per våglängd) i stället för skarpa gränser.
- **Linser** är riktiga glaslinser med sfäriska ytor. Krökningen räknas fram med linsmakarformeln för tjocka linser, så brännvidden stämmer. Därför syns sfärisk aberration (kantstrålar möts närmare linsen) och kromatisk aberration (rött och blått möts på olika avstånd), precis som i verkligheten. F-markeringarna sitter vid linsens riktiga brännpunkter.
- **Speglar** reflekterar bara på framsidan. Buktiga speglar är sfäriska. Beläggningen kan vara aluminium (91 %), silver (~97 %), guld eller koppar med riktig reflektans per våglängd, så att guld speglar gult ljus.
- **Ljuskällor**: vitt ljus kan vara dagsljus (CIE D65), glödlampa (Plancks lag, 2700 K) eller vit LED (blå lysdiod + gul fosfor, ca 5900 K). Varje källa har sitt eget spektrum genom prisma och filter.
- **Ljudbordet** har Dopplereffekt (rörliga högtalare, uppmätt våglängd stämmer med teorin), ljudbang över 343 m/s, temperaturberoende ljudfart och en mikrofon man kan lyssna på.
- **Ljudets fart** i luft beror på temperaturen (331 m/s vid 0 °C, 343 m/s vid 20 °C). Vatten 1482 m/s, stål 5960 m/s.
- **Animeringen** är 700 gånger långsammare än verkligheten för alla toner, så alla ljud rör sig lika fort på skärmen som i riktig luft. Luftpartiklarnas rörelse är förstorad så att man ser den.
- **Ljudbordet** räknar 2D-vågekvationen för lufttrycket på ett rutnät med 1,25 cm rutor, med ljudets riktiga fart (343 m/s) och riktiga frekvenser i Hz. Uppmätta våglängder stämmer med λ = v/f inom några procent. Hårda väggar speglar trycket som riktiga hårda ytor, dämpmaterial bromsar luftens rörelse, och öppna kanter har en 60 cm bred osynlig dämpzon så att nästan inget studsar tillbaka. Högtalare tonas in under några svängningar, som en riktig högtalarmembran.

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

## Innan du pushar en ändring

Kör `python tools/bump_version.py`. Det ger alla JS- och CSS-filer ett nytt versionsnummer i HTML-sidorna, så att besökarnas webbläsare hämtar de nya filerna i stället för gamla sparade kopior.

## Dela försök

Knappen **Dela** på borden kopierar en länk. Hela försöket ligger i själva länken (efter `#`), så ingen server behövs. Den som öppnar länken får exakt samma uppställning.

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
