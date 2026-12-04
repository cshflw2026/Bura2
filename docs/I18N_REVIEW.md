# I18N Proofreading Review — Luka Vala

Full audit of every Croatian (`hr`, default) and English (`en`) key in `src/i18n.js` and `src/i18n-story.js`. Key parity remains 100% matched across both languages. Lines marked `NEEDS NATIVE CHECK` indicate colloquial/idiomatic Adriatic phrasing choices that would benefit from a native coastal Croatian speaker pass.

## Croatian (`hr`) Changes

| Key | Before | After | Notes |
| --- | --- | --- | --- |
| `locationBlockedWanted` | `Autosalon/Garaža zaključani dok te traži policija` | `Autosalon i garaža zaključani su dok te traži policija` | Replaced slash with proper conjunction + auxiliary verb |
| `garageSpawnedToast` | `Auto spreman pred garažom` | `Auto je spreman pred garažom` | Added missing auxiliary `je` |
| `aimAssistOn` | `Pomoć ciljanja: Uklj.` | `Pomoć pri ciljanju: Uklj.` | Idiomatic prepositional phrase (`pomoć pri`) |
| `aimAssistOff` | `Pomoć ciljanja: Isklj.` | `Pomoć pri ciljanju: Isklj.` | Idiomatic prepositional phrase (`pomoć pri`) |
| `leftHandedOff` | `Raspored: Desnoruki` | `Raspored: Za dešnjake` | Natural noun phrase for layout target (`NEEDS NATIVE CHECK`) |
| `leftHandedOn` | `Raspored: Ljevoruki` | `Raspored: Za ljevake` | Natural noun phrase for layout target (`NEEDS NATIVE CHECK`) |
| `reloadBtn` | `Napun.` | `Napuni` | Removed awkward truncation (same 6-char width) |
| `perfWorstLabel` | `Najgori okvir` | `Najgora sličica` | Replaced literal calque `okvir` with `sličica` |
| `perfOver33Label` | `Okviri > 33 ms` | `Sličice > 33 ms` | Replaced literal calque `okviri` with `sličice` |
| `bloodOff` | `Krv: Isključeno` | `Krv: Isključena` | Fixed grammatical gender (`krv` is feminine singular) |
| `bloodReduced` | `Krv: Smanjeno` | `Krv: Smanjena` | Fixed grammatical gender (`krv` is feminine singular) |
| `bloodFull` | `Krv: Potpuno` | `Krv: Potpuna` | Fixed grammatical gender (`krv` is feminine singular) |
| `driveControlSteerOnly` | `Upravljanje autom: Joystick` | `Upravljanje autom: Palica` | Native Croatian control term (`NEEDS NATIVE CHECK`) |
| `driveControlSteerGas` | `Upravljanje autom: Joystick + gas` | `Upravljanje autom: Palica + gas` | Native Croatian control term (`NEEDS NATIVE CHECK`) |
| `hideoutBlockedWanted` | `Policija te još vidi · Prvo im umakni iz vidokruga` | `Policija te još vidi · Prvo joj umakni iz vidokruga` | Fixed pronoun agreement (`policija` is feminine singular -> `joj`) |
| `locationBlockedMission` | `Autosalon i garaža nedostupni tijekom misije` | `Autosalon i garaža nedostupni su tijekom misije` | Added auxiliary verb `su` |
| `deliveryBlockedMission` | `Dostava nedostupna tijekom misije` | `Dostava nije dostupna tijekom misije` | Complete grammatical predicate |
| `m1OfferDesc` | `Prevezi zapečaćeni sanduk s ribarnice u skladište bez pažnje patrole.` | `Prevezi zapečaćeni sanduk s ribarnice u skladište i ne privlači pažnju patrole.` | Replaced literal calque `bez pažnje` |
| `m1CutIntro2` | `Što je unutra, Mara? Miris nije od jutarnje srdele.` | `Što je unutra, Mara? Ne miriše na jutarnju srdelu.` | Natural verb construction for smell (`NEEDS NATIVE CHECK`) |
| `m1CutIntro3` | `Manje pitanja, niži dokovi. Uzmi tamni sedan i pazi na patrolu.` | `Manje pitanja, niža lučka pristojba. Uzmi tamni sedan i pazi na patrolu.` | Fixed mistranslation of "lower dock fees" (`niži dokovi` meant lower elevation docks) |
| `m1Radio1` | `Patrola kapetana Lončara kruži uz rivu — vozi čisto i bez sudara.` | `Patrola kapetana Lončara kruži uz rivu — vozi mirno i bez sudara.` | Replaced calque `vozi čisto` with natural `vozi mirno` |
| `m1Radio2` | `Skladište je na sjeveroistoku grada. Toni "Kišobran" odjava.` | `Skladište je na sjeveroistoku grada. Toni "Kišobran", gotovo.` | Standard Croatian radio sign-off (`gotovo`) |
| `m1CutOutro1` | `Sanduk je u skladištu. Ni ogrebotine na autu.` | `Sanduk je u skladištu. Auto nema ni ogrebotine.` | Complete clause phrasing |
| `m2ObjIntro` | `Prati zadatak` | `Prati upute` | Natural objective wording (`upute` = briefing/instructions) |
| `m2ObjDropoff` | `Odvezi se na točku predaje` | `Odvezi se do mjesta predaje` | Replaced calque `točka predaje` with `mjesto predaje` |
| `m2CutIntro1` | `Gazda kafića na sjeveru duguje tri mjeseca veza u Sidrištu.` | `Gazda kafića na sjeveru duguje za tri mjeseca veza u Sidrištu.` | Added preposition `za` |
| `m2CutIntro2` | `Pazi na terasu — ljudi Viktora Brajkovića jutros su pili tamo.` | `Pazi na terasu — jutros su tamo pili ljudi Viktora Brajkovića.` | Improved Croatian clitic/subject word order (`NEEDS NATIVE CHECK`) |
| `m2CutIntro3` | `Uzmi zeleni hatchback, pokupi knjigu dugova i ne okreći leđa.` | `Uzmi zeleni hatchback, pokupi knjigu dugova i čuvaj leđa.` | Natural idiom (`čuvaj leđa` = watch your back) |
| `m2CutConf1` | `Čekaj, Matiću! Gospodin Sidro je rekao da ovdje više nitko ne kupi!` | `Stani, Matiću! Gospodin Sidro je rekao da ovdje više nitko ne ubire!` | Eliminated ambiguity (`kupi` = buys vs `ubire` = collects debt) |
| `m2CutOutro1` | `Pola rive je čulo pucnjavu, ali vožnja je čista.` | `Pola rive čulo je pucnjavu, ali čist bijeg, Dino.` | Replaced calque `vožnja je čista` + proper clitic position (`NEEDS NATIVE CHECK`) |
| `m2CutOutro2` | `Knjiga je tu. Viktor zna da ne spavamo.` | `Knjiga je na sigurnom. Viktor je dobio poruku.` | Aligned meaning with `en` (`Ledger is safe. Viktor got the message.`) |

## New Keys Added (Both `hr` & `en`)

| Key | `hr` | `en` | Purpose |
| --- | --- | --- | --- |
| `speakerSuffixPhone` | `telefon` | `phone` | Remote phone speaker tag in cutscene subtitles |
| `speakerSuffixRadio` | `radio` | `radio` | Remote radio speaker tag in cutscene/SPEAK subtitles |

## English (`en`) Changes

| Key | Before | After | Notes |
| --- | --- | --- | --- |
| `locationBlockedWanted` | `Closed while wanted by police` | `Dealership & garage closed while wanted` | Matches Croatian specificity |
| `m1CutIntro1` | `Dino, I have a sealed crate. It needs off Sidrište before noon.` | `Dino, I have a sealed crate. It has to be off Sidrište before noon.` | Standard grammar (`has to be`) |
| `m1CutIntro2` | `What is inside, Mara? That smell isn't morning sardines.` | `What's inside, Mara? Doesn't smell like sardines.` | Concise natural spoken rhythm (fits 2-line subtitle budget) |
| `m1CutIntro3` | `Fewer questions, lower dock fees. Take the sedan and dodge the patrol.` | `Fewer questions, lower dock fees. Take the dark sedan and dodge the patrol.` | Preserved `dark sedan` clue from `hr` |
| `m1Radio1` | `Captain Lončar's patrol is sweeping the quay — keep it clean.` | `Captain Lončar's patrol is sweeping the quay — keep it smooth.` | Matches revised Croatian `vozi mirno` |
| `m1Radio2` | `The warehouse is northeast. Toni "Kišobran" out.` | `The warehouse is northeast. Toni "Kišobran", out.` | Punctuation polish |
| `m1CutOutro1` | `Crate is locked inside. Not a scratch.` | `The crate is inside. Not a scratch on the car.` | Added article and car reference matching `hr` |
| `m2CutIntro2` | `Watch the terrace — Viktor Brajković's boys were drinking there.` | `Watch the terrace — Viktor Brajković's men were there this morning.` | Matches `jutros` ("this morning") in `hr` |
| `m2CutOutro1` | `Half the quay heard shots. Clean driving, Dino.` | `Half the quay heard shots. Clean getaway, Dino.` | More natural crime-story phrasing |
