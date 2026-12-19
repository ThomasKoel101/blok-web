# Fermi

Elk fermentatiepotje wordt een levend karakter dat aandacht vraagt: burpen, proeven, oogsten.
Offline-first PWA zonder buildstap of server.

## Starten

```sh
cd fermi
npm start        # of: python3 -m http.server 8080
npm test         # unit-tests van de fermentatielogica
```

Open http://localhost:8080. Onder **Meer → Demo-potjes laden** zie je alle stemmingen direct.

## Stijl

Redactioneel en rustig: linnen, klei en inkt met één pekelgroen accent (donkere modus: nacht, turf en krijt).
Grote strakke koppen in het systeemlettertype (SF Pro op iPhone, Roboto op Android), kleine labels in kapitalen,
lijnen in plaats van kaartjes en zwarte of omlijnde pil-knoppen. Karakters staan op kleitegels en zijn grijs in
rust: kleur betekent dat een potje aandacht vraagt. Emoji worden niet gebruikt in koppen en knoppen.
Het logo is een linnen F met drie belletjes op pekelgroen (`icon.svg`, `icons/`).

## Installeren op je telefoon

Fermi is een installeerbare PWA. Zet de map `fermi/` op een HTTPS-host (bijv. GitHub Pages, Vercel of Netlify)
en open de URL op je telefoon:

- **Android (Chrome)**: Meer → Installeren, of het browsermenu → "App installeren".
- **iPhone/iPad (Safari)**: Delen → "Zet op beginscherm".

Live: **https://thomaskoel101.github.io/blok-web/** (branch `gh-pages`, met de inhoud van `fermi/` in de
hoofdmap). Bijwerken: kopieer de app-bestanden naar die branch, verhoog `CACHE` in `sw.js` zodat telefoons de
nieuwe versie ophalen, en push.

Na de eerste keer openen werkt de app volledig offline. Let op: het Claude-artifact is alleen een preview; daar
draait geen service worker en kun je niet installeren.

## Structuur

| Bestand | Inhoud |
| --- | --- |
| `js/templates.js` | 50 fermentatie-templates in 7 soorten (zuurdesem en ginger bug als starter: aanrecht of koelkast) (zout, duur, burp-ritme, uitleg, fouten), NL/EN |
| `js/logic.js` | Pure logica: status, burp-schema, stemming, urgentie, stil-uur, temperatuur, oogst, F2, badges, CSV |
| `js/ingredients.js` | Eigen ferment: ingrediëntendatabase, specerijen met smaakhint, afleiding van methode/zout/duur/burp, veiligheidscheck, seizoen en avatar |
| `js/characters.js` | SVG-karakter per soort (ook gegenereerde avatars); gezicht en extra's volgen de stemming |
| `js/app.js` | Schermen: Vandaag, Plank, Nieuw (2 stappen), Potje, Fermidex, Archief, Kahm-checker, Meer |
| `js/notify.js` | Lokale meldingen, stil-uur, dringende F2-drukwaarschuwing |
| `js/store.js` | Opslag in `localStorage` |
| `sw.js` | Service worker: app-shell offline (stale-while-revalidate) en meldingen met "Geburpt"-actie |
| `manifest.json`, `icons/` | Web-app-manifest en PNG-iconen (192, 512, maskable, Apple) zodat Fermi installeerbaar is |

## Requirements-dekking

- **F1–F12**: potje aanmaken met naam, template, start, liter en foto; zoutcalculator; doelduur met aftelbalk
  en status; burp-schema met afvinken in één tik (en ongedaan maken); Vandaag-overzicht op urgentie; meldingen
  met stil-uur; logboek (notitie, smaak 1–5, foto, observaties); oogsten naar koelkast met houdbaarheid; archief
  met herhaal-knop; temperatuur schuift de duur mee (×2 per 10 °C); tweede fase (kombucha F1 → F2); eigen
  template van een batch.
- **Tamagotchi (T1–T6)**: stemming wordt altijd uit data afgeleid (`mood()` in `logic.js`): slaperig, blij,
  opgeblazen (groeit met hoe laat de burp is), benauwd met barstjes in het deksel, nieuwsgierig met lepeltje,
  trots met kroontje, moe en grijs, met pensioen. Plank-weergave, Fermidex, streaks en badges. Niets gaat dood.
- **Templates (K1–K3)**: filter op werelddeel en moeilijkheid, infopagina met "goed" en veelgemaakte fouten,
  miso krijgt een maandelijkse check in plaats van burpen, citroenen worden geschud.
- **Veiligheid (V1–V5)**: kahm/schimmel-checker zonder karakter, zoutwaarschuwing onder de ondergrens, dringende
  F2-drukmelding ook in stil-uur (instelbaar), disclaimer, pekel-gewichttip bij groente-templates.
- **N1–N5**: offline (service worker, lokale opslag), aanmaken in 2 schermen, status altijd ook als tekst,
  NL en EN, CSV-export plus JSON-back-up/terugzetten.

## Sauzen: pureren en bottelen

Hot sauce, Ananas-hotsauce, Sinaasappel-chilisaus, Everyday hot sauce, Sriracha en harissa (`blend` in `templates.js`) worden na het
fermenteren eerst gepureerd. In plaats van "Oogstklaar" staat er "Klaar om te pureren", met een melding op dat
moment. Pureren opent een checklist per recept (afgieten, blenden met een richtlijn voor pekel in gram, recept-
extra's, zeven, bottelen); daarna is bottelen het oogsten: koelkast, houdbaarheid en Fermidex. Sauzen die al
fermenteerden krijgen de stap automatisch.

## Kombucha F2 met smaak

Na kombucha F1 kies je bij "Kies een smaak" de tweede fase: **blauwe bes & hibiscus**, **citroengras & gember**
of **cheong** (elke dag burpen, met hoeveelheden per fles van 500 ml), of je voert een **eigen smaak** in: naam,
recept, burp-ritme en aantal dagen. Eigen smaken worden bewaard (`state.flavors`) en staan de volgende keer in de
lijst; verwijderen verbergt ze alleen, zodat potjes met die smaak hun recept houden. Zelfde karakter, nieuwe klok.

## Agenda (één tik)

In elk lopend potje (geen starters) staat een blok **Agenda** met het proefmoment en het oogstmoment (bij sauzen:
pureren), altijd om 15:00 op de eerste dag dat het zover is. "In agenda" opent Google Agenda met een ingevuld item
(titel, tijd, recept, venster en een link terug naar het potje); daar tik je op Opslaan. "Andere agenda (.ics)"
downloadt beide momenten als agendabestand. Verschuift een datum (bijv. door een andere temperatuur), dan staat
er "verschoven" met een knop om hem opnieuw te zetten. Geen server en geen login; logica in `js/calendar.js`.

## Eigen ferment (E1–E10)

Via **Nieuw → Eigen ferment** kies je zelf groenten en specerijen.

- **E1/E2**: 34 groenten met categorie, hardheid, suiker en seizoen; ontbreekt je groente, dan kies je de soort en
  gebruikt Fermi de standaardwaarden van die categorie.
- **E3/E4**: meerdere groenten met gewicht (de zwaarste is de hoofdgroente) en specerijen uit een lijst of vrij,
  met optionele hoeveelheid.
- **E5/E6**: kool en blad droog zouten op 2%, overige groente in pekel van 2,5–3% (hard = 3%), zout in gram;
  duur en burp-ritme volgen uit categorie en suikerrijkdom. Alles is aanpasbaar, met "Herstel voorstel".
- **E7**: waarschuwing bij zout onder 2%, meer dan ca. 25% zoet fruit en zetmeelrijke groente.
- **E8/E10**: smaakhint per specerij en een seizoenslabel per groente.
- **E9**: na oogsten "Bewaar als eigen template" (recept en avatar gaan mee).
- **Avatar**: vorm en kleur van de hoofdgroente, strepen van de tweede groente, stipjes per specerij; een seed
  bepaalt hoedje en blosjes. Opnieuw genereren, naam en kleur aanpassen. Het potje gebruikt verder alle
  bestaande stemmingen, timers en meldingen.

## Zuurdesem (Z1–Z40, eerste versie)

- **Voeden** met verhouding (1:1:1, 1:2:2, 1:5:5), calculator in grammen en een piekvoorspelling die meeschuift met de keukentemperatuur.
- **Status na voeden:** rijzend, piek of zakkend op een tijdlijn.
- **Rijzing meten met foto's:** startfoto (bodem- en oppervlaktelijn slepen), daarna meetfoto's met het spookbeeld van de startfoto voor hetzelfde kader. Alleen de start- en piekfoto worden bewaard.
- **Bakplanner:** kies wanneer het brood uit de oven komt; Fermi rekent terug (wakker maken uit de koelkast, levain, autolyse, mengen, bulkrijs, vormen, koude of warme narijs, oven, bakken, afkoelen), met het basisrecept desembrood (bakkerspercentages) en waarschuwingen voor stappen in je nachtrust.
- **Bakmodus:** grote aftelklok, uitleg per stap, stretch & folds, Klaar, +15 min en Overslaan; het schema schuift mee. Meldingen bij piek, bakstappen en folds.
- **Eén starter tegelijk.** Logica in `js/sourdough.js`, schermen in `js/app.js`.

## Keuzes bij de open vragen

- **Gamification**: alleen visueel plus badges en streak; geen punten of levels, om het niet-straffend te houden.
- **PWA vs native**: gebouwd als PWA om het burp-ritme snel te kunnen valideren. Meldingen komen zolang de app
  (of de geïnstalleerde PWA) actief is, en worden vooraf ingepland via Notification Triggers waar de browser dat
  ondersteunt. Voor gegarandeerde meldingen bij een gesloten app is native (of web push met server) nodig;
  `logic.js` is daarvoor herbruikbaar.
- **QR-sticker (later)**: de deeplink `#/jar/<id>?do=burp` logt al een burp, dus een QR-code naar die URL werkt.

> Template-waarden zijn richtwaarden bij ca. 20 °C uit vakkennis en **niet per bron geverifieerd**.
> Laat ze checken voordat de app live gaat.
