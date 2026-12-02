# De Techniekladder van Substrate
*Synthese van 15 onafhankelijke sparrondes (3 rondes elk met Opus, Fable, Astra, Sol en Grok 4.7)*

---

## 1. De leidende wet van de ladder (anti-Goodhart op onszelf)

Elke sport op de ladder voldoet aan vijf harde eisen:
1. **Waarde voor wie Substrate vanmiddag weer verwijdert:** Sport 1 geeft één vakmens of MKB-bedrijf binnen 5 minuten na het aanwijzen van één rommelige klusmap of maildraad een antwoord waar hij direct op kan handelen, met klikbare bron en zonder één formulier in te vullen.
2. **Nul wegwerpwerk (dezelfde DNA-structuur van Sport 1 tot Sport 7):** Elke sport is de ontaarde vorm van de volgende. Klimmen betekent een klep openzetten of een parameter optillen, nooit de kern herschrijven.
3. **Binaire goedheidsproeven, nooit een score:** Elke sport heeft een proef die slaagt of zakt in het echte werk. Geen tellers, geen ranglijsten, geen uitnodigingsbanners, geen KPI's die we kunnen gamen.
4. **Anti-chatbotgrens in het scherm + 100% open source:** Het scherm op Sport 1 heeft vier vaste plekken (bron, letterlijke spannes, openbaar sjabloon gevuld met alleen die spannes, en een lege sluiting), zonder proza-vak en zonder schrijfrecht voor het model op het log. Alle sjablonen, patronen en humus zijn 100% open source, zonder patenten of pacht.
5. **Optionele eurospan (geld stil overbodig maken):** Vandaag werkt geld (euro's, facturen, banken) gewoon normaal mee, maar in elke daad is het eurobedrag een optionele span die wettig leeg mag blijven (zonder meter op leegte). Hulp, materie, capaciteit en open kennis sluiten zo steeds vaker rechtstreeks zonder dat er een euro hoeft te bewegen.

---

## 2. Het ene fundament vanaf Dag 1 (de map zelf is het dossier)

Om te zorgen dat Sport 1 al het volledige DNA van het verrijkte eindbeeld draagt én dat vertrek letterlijk nul kost, leeft elk dossier als gewone, menselijk leesbare UTF-8-bestanden op de eigen schijf:

```text
<klus-of-bedrijfsmap>/
  Stukken/            # Originele ongewijzigde mails, PDF's, Excel, tekeningen, foto's (SHA-256)
  Bron/               # Append-only korrels: letterlijke bronspanne (start..end), stukversie, herkomst
  Mandaat/            # Append-only verbintenissen: kolommen met bereik, voorwaarde, uitzondering, aanname
  Gevolg/             # Append-only uitvoering: levering, meting, betaling, correctie, herstel, heropening
  Werkblad.txt        # Direct leesbare actuele stand, open leemtes en terugweg (ook offline op papier)
  Lees mij.txt        # Uitleg van velden en relaties in gewone taal
  manifest.sha256     # Integriteitscontrole van alle gepubliceerde bestanden
  .substrate-cache/   # VOLLEDIG WEGWERPBARE zachte laag (LLM-extracties, vectoren, Rosetta-index)
```

### Vijf onwrikbare garanties vanaf Sport 1
1. **De letterlijke verwijderproef:** Verwijder `.substrate-cache/`, het lokale model en de hele applicatie. De map blijft offline volledig leesbaar en reconstrueerbaar: wat toen bekend was (`Bron`), wie wat vrijgaf (`Mandaat`) en wat aantoonbaar gebeurde (`Gevolg`). Een nieuwe modelversie verandert nooit met terugwerkende kracht wat iemand wist, toezegde of deed.
2. **Uitvoer zijn bronspannes, geen verzonnen waarden:** Het lokale model wijst per bewering alleen exacte bronspannes (`source_id`, `start`, `end`) of `onbekend` aan. Deterministische code haalt de letterlijke tekst op. Een bewering zonder bron kan structureel niet bestaan.
3. **Velden als tralie-intervallen en gerichte voorwaarden:** "Eind maart" is `[21, 31] maart`; "31 maart" is een verfijning (doorsnede `{31}`). Onenigheid is exact een **lege doorsnede**. Relaties scheiden *hier blijkt dit uit* (lezen) van *dit werk steunt op deze voorwaarde* (gerichte heropening: `gedragen`, `weerlegd` of `open`).
4. **Tweesporig zoeken + letterlijk vergelijken (het 40 mm vs. 42 mm-principe):** Vectoren vinden semantische verwantschap (*keerring* bij *afdichting*), exacte verwijzingen pakken elk onderdeelnummer, orderregel en revisie zodat niets wegzakt, en gestructureerde/letterlijke vergelijking op volledige bronfragmenten (met kolomkop, rijnaam en voorwaarde) voorkomt dat 2 mm verschil of *"mits oude as"* ooit verdwijnt in cosine-similarity.
5. **Eerst het goedkope, dan het lokale model:** Deterministisch lezen (tekst, UBL, CSV, mailkoppen, maten, bedragen, revisies) geeft binnen seconden resultaat. Het gekwantiseerde lokale 9B tot 12B model op 16 GB VRAM verwerkt daarna gericht de relevante pagina's en scans.
6. **Gesloten woordenschat van daden (`open`, `span`, `getuig`, `sluit`) met afgeleide vouw:** Het heden is een pure berekening (vouw) over het alleen-toevoegen log, geen los statusveld dat door een klok of model stiekem vooruit schuift. En het systeem scheidt *afwezig* (nog niet gekeken) scherp van *leegte* (bewust bekeken en leeg). Binnenshuis werkt de tweede lezer (bij vakantie of ziekte) al op Sport 2 vóórdat er een tweede bedrijf meedoet.

---

## 3. De zeven sporten van de Techniekladder

| Sport | Wat openklikt | Waarom een vakmens dit vandaag direct wil | Magnetische brug naar volgende sport | Binaire goedheidsproef (slaagt of zakt) |
|---|---|---|---|---|
| **1. De Stille Werkbank & Drie Boeken** | Eén aangewezen klusmap of maildraad levert lokaal `Bron / Mandaat / Gevolg` plus precies **5 universele vondsten**: (1) tegenstrijdige aanwijzingen (40 vs 42 mm), (2) open voorwaarde/uitzondering ("grond uit achtervak blijft liggen"), (3) ontbrekend beslissend stuk (`onbekend`, bijlage C ontbreekt), (4) afwijking tussen afspraak en uitvoering/factuur, (5) aantoonbare revisievervanging. Op rustige momenten is het scherm eerlijk leeg. Plus eerste **open start-humus** (vakcontrastkaarten zoals zand vs. klei). | Binnen 5 minuten staat de ene vergeten uitzondering, tegenstrijdige maat of ontbrekende bijlage met aanklikbare bron voor je neus. Geen formulieren, boekhouding blijft staan. | De vakmens wil precies die ene gevonden afspraak en grens meegeven aan de uitvoerder, klant of leverancier. | Verwijder `.substrate-cache/` en het model: alle vastgelegde bronnen, mandaten, uitzonderingen en open leemtes zijn offline terug te vinden. Haal een beslissende bijlage weg: het antwoord wordt eerlijk `onbekend` met exacte leemte. Nul verzonnen velden zonder letterlijke bronspanne. |
| **2. Het Zelfstandige Werkstuk & De Tweede-Keer-Strook** | Het **Membraan** opent klasse 1: uit het dossier rolt één rustig, offline leesbaar **overdrachtsblad** (op papier of telefoon zonder account) én voor facturen/orders een **tweede-keer-strook** (4 vaste regels: betalen + naamcheck-waarschuwing, ingebedde UBL-gegevens, retourkenmerk voor vragen, en wat de ontvanger bij een tweede keer zelf mag en kan). Prijzen, marges en private bestanden blijven binnen. | De machinist weet op de werkplek exact wat ligt te wachten; de klant hoeft niets over te typen en bewaart patroon/garantie/maten. Volledig bruikbaar voor wie Substrate nooit aanzet. | De ontvanger antwoordt gewoon per mail, brief of pen ("achtervak laten liggen" of "er staan twee appelbomen!") en wil hetzelfde gemak voor zijn eigen werk. | Een ontvanger zonder account of Substrate kan met alleen het blad handelen of exact dat ene punt heropenen. De bijlage lekt nul interne prijzen, marges of niet-vrijgegeven stukken. |
| **3. De Grensrij & Verharding** | Twee bedrijven lijmen hun boeken aan de grens via een Merkle-DAG zonder centrale server. **Onafhankelijke triangulatie** (twee onafhankelijke getuigen zonder gemeenschappelijke pen) en **de bank als onwetende notaris** (eenmalige kenmerkcode + EU naamcheck + rekeningcontinuïteit) verharden korrels zonder goedkeuringsknopjes en blokkeren factuurfraude. Lege doorsnede op een veld opent één kalm, gespiegeld scherm bij beide partijen. Herroepen = automatisch verzachten van wat erop steunt. | Misverstanden over maat, datum of prijs komen weken te vroeg boven zonder ruzie. Afstemming en factuurfraude verdwijnen; boeken sluiten zichzelf via gewone betalingen. | Een open voorwaarde of levering blijkt af te hangen van de leverancier van je leverancier, of drie partijen zien een gesloten schuldenkring. | Bij een geënsceneerde onenigheid (31 maart vs 7 april) openen beide schermen en zijn beide logboeken na samenvoegen identiek bij elke aankomstvolgorde. Een vervalste IBAN-wissel komt nooit groen binnen. Een ingetrokken bewering verzacht direct wat erop steunt, ook na offline tijd. |
| **4. De Draagbare Keten (Open Petri Nets)** | Meerstapsketens ($A \to B \to D \to C$) met getypeerde Open Petri Net-grenzen (invoer, uitvoer, tijdvenster, bestemming van reststromen, geen afval aan de rand). Atomaire opties op schaarse capaciteit $C(r,t)$. Bij uitval halverwege start herstel vanaf de feitelijke markering. Eerste 3-partijen **cyclusverrekening** (liquiditeit zonder krediet). | Geen halve ketenverplichtingen, geen onbedoeld afval, minder vastzittend werkkapitaal, en bij uitval direct zichtbaar waar het materiaal is en wie mag opvangen. | Afgeronde en gestrande ketens leveren contrasterende praktijkgevallen op ("werkte op zand, faalde op klei"). | Trek één schakel vóór binding terug: nul halve verplichtingen. Laat een schakel ná uitvoering uitvallen: opvang, verantwoordelijke en herstel zijn gedekt vanaf de echte toestand. Elke cyclusverrekening klopt tot op de cent in alle boeken. |
| **5. De Begrensde Open Atlas & Rosetta-Korrels** | Elke knoop ijkt lokaal tegen openbare **Rosetta-korrels** (taalankers, UBL/RGS/SBI-vakankers, contrastparen) zodat `vec2vec`-bruggen en relatieve representaties lokaal werken zonder dat bedrijfsdata de machine verlaat. De Atlas groeit uit contrasterende paren, tegenvoorbeelden en **selectiediagrammen** (Pearl & Bareinboim). Bijdragen gaan alleen als optelbare, tijdelijke ankercellen op het getij. | Vóór uitvoering weten welke lokale proef het verschil maakt, en vakkennis uit andere bedrijven raadplegen zonder één eigen geheim af te staan. | Een vreemd vakgebied herkent precies dezelfde fysieke of functionele proef (een zeilmaker herkent de vouw van de conciërge). | **De spiegel-proefsteen:** trek een bedrijf terug uit de Atlas; op het volgende getij is de kaart gelijk aan de wereld waarin het nooit meedeed, het gat verraadt zijn vorm niet, en lokaal werkt alles door. Een overdrachtsclaim met selectiediagram benoemt expliciet welke lokale toets nodig blijft. |
| **6. De Tensor-Stofwisseling** | Eén vrije-energievergelijking op eindige temperatuur ($F_T = \mathbb{E}[E] - T H$) draagt zowel efficiënte geleiding als stille ***lila*-resonantie** binnen toelaatbare harde grenzen. Cyclusverrekening op schaal, **gedeelde herstelreserves** gevoed op het moment van voordeel, en de **koolstofpomp** (humus: kennis gaat van vezel naar verbinding in de Fisher-metriek, met vergeten van herkomst). | Ketens en onverwachte kruisbestuivingen (zoals reststromen en retourritten) vinden elkaar stil op de achtergrond; uitval van een partner wordt gedragen zonder kettingreactie. | Cumulatieve effecten over meerdere ketens heen (zoals een waterbekken) vragen om gezamenlijke begrenzing. | Uitval van een willekeurige knoop wordt binnen de reserve opgevangen. Composteerde humus is statistisch niet te onderscheiden met of zonder één specifiek bedrijf, en laat een nieuwkomer op Sport 1 een verzegelde praktijkproef halen waar hij zonder humus zakt. |
| **7. De Levende, Heropenbare Bodem** | Het volledige verrijkte eindbeeld: **Platonisch Kompas** als partiële orde ($K = \bigcap K_i$, krimpen kan draaien niet, DPP-volumeweging op genealogische onafhankelijkheid, braakveld tegen Goodhart), **polycentrische kringen (Ostrom)** voor cumulatieve en stemloze gevolgen, **De Tweede Keer** in elke levering, en **Het Recht op Heropening** via de simpele terugweg op elk oud blad. | Een wereldwijde stille economie waarin rust, eerlijkheid, vrijheid om te beginnen/vertrekken en blijvend herstel voor mens en bodem vanzelf samenvallen. | De herziene uitkomst wordt de start-humus voor elke volgende tweede keer. | Een derde die nooit partij was krijgt jaren later, na vertrek van de maker, via de regel op het oude blad een onafhankelijk gefinancierd onderzoek, tijdelijke bescherming bij dreigende schade, en bij vastgesteld verband aantoonbaar herstel dat Atlas, reserves en Kompas verfijnt. Geen meerderheid kan het kompas draaien. |

---

## 4. Het Google GPU-trainingsplan voor morgen (100% openbaar en synthetisch)

Bedrijfsdata verlaat de lokale machine nooit. De cloud-GPU-uren worden gericht besteed aan **twee kleine, open artefacten** die direct lokaal draaien binnen 16 GB VRAM (gekwantiseerd 9B tot 12B model + kleine inbedder):

### Artefact A: De Vaardigheidsadapter "Werkbank-Lezer" (QLoRA, rang 16 tot 32)
* **Taak:** Uit een klein dossier (mails, offertes, tekeningen, pakbonnen, facturen, tabellen) per gevraagde werkbewering exact aanwijzen:
  1. De status: `Bron`, `Mandaat`, `Gevolg`, of `Onbekend`.
  2. **Alleen letterlijke bronspannes** (`source_id`, `span_start`, `span_end`) inclusief scope (kolomkop, rijnaam, geldige voorwaarde, uitzondering, revisie), of de precieze ontbrekende schakel bij `Onbekend`.
  3. Verwijzen naar het **oorspronkelijke bericht**, nooit naar een geciteerde kopie in een maildraad.
* **Trainingsdata (100% synthetisch uit gestructureerde grondwaarheid + openbare UBL/Peppol/TED-rectificaties):**
  * **Contrast Sets (minimale paren):** *akkoord mits* vervuld vs. niet vervuld; *is goed* als bevoegd akkoord vs. geciteerd oud vs. onbevoegd; 40 mm op B vs. 42 mm in vrijgavemail; ontbrekende bijlage C; twee appelbomen; 4 cm == 40 mm in een volledig sluitend dossier (zodat een laf model dat overal `Onbekend` zegt direct zakt!).
  * **SFT + DPO:** afgewezen paren zijn antwoorden met een niet-gedekte bronspanne, een weggelaten voorwaarde/uitzondering, of een gok waar `Onbekend` hoorde.

### Artefact B: De IJkkop op Rosetta-Korrels (kleine contrastieve projectiekop / relatieve representatie)
* **Taak:** Elk lokaal inbedmodel lokaal uitlijnen op één openbare set **Rosetta-korrels** (taalankers NL/EN/DE/FR, vakankers uit UBL/RGS/SBI/Incoterms, en minimale zakelijke contrastparen zoals factuur vs. creditnota, btw verlegd vs. nultarief, herinnering vs. ingebrekestelling).
* **Achtergehouden toetsankers:** Elke lokale knoop meet offline zijn eigen ijkkwaliteit, zonder ooit bedrijfsdata te delen.

### De zes binaire faalproeven (Anti-Goodhart Verzegelde Toetsbank)
Een aparte, verzegelde toetsset (andere generator, andere auteurs/sjablonen, inclusief echte openbare rectificaties zoals Gorinchem 12:00 vs. 13:00). Uitslag is een **lijst gezakte gevallen**, geen percentage om op te sturen. Eén kritieke fout = gezakt:
1. **Bevoegdheid en bereik:** geciteerd/onbevoegd akkoord nooit opwaarderen tot mandaat; voorwaarde/uitzondering nooit verliezen.
2. **Aantoonbare uitvoering:** offerte, factuur of verzendmelding nooit opwaarderen tot levering of betaling; deellevering nooit tot geheel.
3. **Bewijsplaats en precieze leemte:** elke aangewezen spanne bevat de letterlijke tekst; bij verwijderde bijlage moet het antwoord omslaan naar `Onbekend` met de ontbrekende bijlage; bij een volledig sluitend dossier (4 cm = 40 mm) mag het juist *niet* laf `Onbekend` zeggen.
4. **Gerichte heropening:** twee appelbomen heropent precies de plaatsgebonden graafvrijgave en laat een onafhankelijke levering ongemoeid.
5. **Vorm-invariantie (CheckList / Gedaanteproeven):** vertalen, herschikken of rommelige OCR verandert de status niet; één bedrag wijzigen verandert precies één korrel; een lokaas-IBAN wordt niet gepakt.
6. **Echte lokale 16 GB proef:** de gekwantiseerde werkkopie haalt dezelfde 6 proeven lokaal op realistische dossiers binnen werkbank-doorlooptijd.
