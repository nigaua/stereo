# Convorbirea Hackstage

## Context și produs

Proiectul Hackstage este SetRoute, un asistent pentru festivalieri care îi ajută să aleagă artiști, să-și organizeze timpul și să-și adapteze traseul în funcție de aglomerație, buget și preferințe. Echipa a decis să continue pe repository-ul lui Andrei, `nigaua/stereo`, păstrând motorul existent de rezervări.

Direcția de produs stabilită în conversație este o experiență simplă, cu un singur drum principal: alegi artiștii, primești un plan și îl confirmi. Utilizatorul poate descrie liber ce caută, iar agentul recomandă locuri și adaptează traseul când apar cozi sau întârzieri. Harta 3D și experiența vizuală distinctivă rămân parte din prezentare.

## Schimbări implementate

- Fluxul clientului a fost simplificat, astfel încât programul să apară după selectarea artiștilor, cu preferințe opționale.
- Programul evidențiază următorul concert, ora la care trebuie pornit și recomandări pentru intervalul liber.
- Planificatorul acceptă cereri în limbaj liber, de exemplu: „Suntem 4 la Main Stage. Unde putem mânca sub 40 lei?”
- Agentul verifică bugetul, disponibilitatea, distanța și timpul, apoi afișează o propunere înainte ca utilizatorul să confirme.
- Pentru aglomerație, aplicația compară ruta curentă cu o alternativă pe hartă. Ruta rezervată rămâne activă până la acceptarea alternativei.
- Au fost îmbunătățite notificările și afișarea pe mobil.
- Modificările la agent sunt izolate. Motorul de rezervări al lui Andrei a rămas intact.

## Verificare și limitări

Build-ul a reușit. Testele au raportat 57 trecute și unul omis, acesta din urmă necesitând acces Gemini live. Au fost verificate local rezervările, codurile QR, sincronizarea grupului și rerutarea.

Fără `GEMINI_API_KEY`, agentul folosește interpretarea locală. Nu a fost verificată integrarea Gemini live. Datele festivalului sunt simulate, iar prețurile sunt estimative. Schimbările unei rute cu mai multe operațiuni se execută succesiv.

## Backup și publicare

Au fost create backupuri locale pentru versiunile existente în `/Users/edi/Downloads/SetRoute-backups-074124`. Modificările au fost salvate în commitul `e39bdaf` (`Guide festival plans from artist selection through read-only AI previews and live rerouting`) și publicate pe branch-ul `main` al repository-ului GitHub `nigaua/stereo`. Ultima verificare a confirmat că `main` pointează la commitul `e39bdaf`.

Capturile și raportul verificărilor vizuale sunt în `/Users/edi/Downloads/SetRoute-backups-074124/verificare-guided/`.

## Următorii pași

1. Configurează `GEMINI_API_KEY` și verifică agentul cu Gemini live.
2. Înlocuiește datele demonstrative cu date reale de festival și validează prețurile.
3. Repetă demo-ul pe dispozitive fizice și verifică experiența completă a utilizatorului.
