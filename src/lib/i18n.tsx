import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from "react";
import { useStoredState } from "./useStoredState";

export type Lang = "cs" | "en";

// Modulový jazyk – čtou ho i čisté funkce (format.ts apod.), které nejsou
// React komponenty. Provider ho nastaví při renderu (viz LangProvider), takže
// při změně jazyka se překreslí celý strom a čisté funkce vrátí správný text.
let currentLang: Lang = "cs";

export function getLang(): Lang {
  return currentLang;
}

export function detectLang(): Lang {
  if (typeof navigator === "undefined") return "cs";
  const l = (navigator.language || "").toLowerCase();
  return l.startsWith("cs") || l.startsWith("sk") ? "cs" : "en";
}

// Anglický slovník. Klíč = česká předloha (kanonický text v kódu). Když text
// v EN chybí, vrátí se česká předloha (bezpečný fallback).
const EN: Record<string, string> = {
  // App
  "Chyba načítání": "Loading error",
  "Geolokace není v tomto prohlížeči dostupná.":
    "Geolocation isn’t available in this browser.",
  "Polohu se nepodařilo zjistit.": "Couldn’t determine your location.",
  místo: "place",
  "{n} m n. m.": "{n} m a.s.l.",
  "Nadmořská výška předpovědi": "Forecast elevation",
  dnes: "today",
  "Vybrat místo": "Choose place",
  "Vybrat den": "Choose day",
  "Pršelo, {mm}": "It rained, {mm}",
  Nepršelo: "It stayed dry",
  "Ano, právě prší": "Yes, it’s raining",
  "Ano, už za chvíli": "Yes, any minute",
  "Nejspíš ano": "Probably yes",
  "Ne, bude sucho": "No, staying dry",
  "Dnes už ne": "Not anymore today",
  "Dnes ne": "Not today",
  "většinu dne": "most of the day",
  "během hodiny": "within the hour",
  "kolem {h} h": "around {h}:00",
  "od {h} h": "from {h}:00",
  "Bude sněžit, {when}": "Snow {when}",
  "Možná sníh, {when}": "Maybe snow {when}",
  "Ano, {when}": "Yes, {when}",
  "Možná, {when}": "Maybe, {when}",
  "Přejít na dnešek": "Go to today",
  Dnes: "Today",
  "Radar srážek": "Precipitation radar",
  Radar: "Radar",
  "Ukázat na radaru": "Show on radar",
  "Teď {n}°, dnes {min}° až {max}°": "Now {n}°, today {min}° to {max}°",
  "{min}° až {max}°": "{min}° to {max}°",
  "Bez dat": "No data",
  Nastavení: "Settings",
  "U tebe teď prší": "Rain at your location now",
  "Déšť u tebe za ~{n} min": "Rain reaching you in ~{n} min",
  "U tebe bez srážek": "No rain at your location",
  Zobrazení: "View",
  "Otevřít radar": "Open radar",
  "Načítám počasí…": "Loading weather…",
  "Zdroj dat (model)": "Data source (model)",
  "Předpověď z Open-Meteo. Modely lze porovnat v meteogramu (ikona oka → multimód). ČHMÚ ALADIN pokrývá jen ČR a krátké okno – když nemá data, přepni na jiný model.":
    "Forecast by Open-Meteo. Models can be compared in the meteogram (eye icon → multi). ČHMÚ ALADIN covers only Czechia and a short window – switch to another model when it has no data.",
  "Vzniklo z frustrace, že chybělo počasí s intuitivním UX a přehledným zobrazením dat bez paywallu a reklam.":
    "Born out of frustration that there was no weather app with intuitive UX and a clear presentation of data without a paywall or ads.",
  "Jste offline – zobrazuji uloženou předpověď z {when} ({rel}).":
    "You’re offline – showing a saved forecast from {when} ({rel}).",
  "Načítání trvá dlouho. Máme pro toto místo uloženou předpověď z {when} ({rel}).":
    "Loading is taking a while. We have a saved forecast for this place from {when} ({rel}).",
  "Zobrazit uloženou předpověď": "Show saved forecast",
  "Uložená předpověď z {when} ({rel}).": "Saved forecast from {when} ({rel}).",
  "Načíst čerstvou": "Load latest",
  "Čerstvou předpověď se teď nepodařilo načíst.":
    "Couldn’t load the latest forecast right now.",
  "Předpověď se nepodařilo načíst": "Couldn’t load the forecast",
  "Služba s předpovědí teď od vás dostala moc dotazů. Zkuste to za chvíli.":
    "The forecast service got too many requests from you. Try again in a while.",
  "Uložená předpověď pro toto místo": "Saved forecast for this place",
  "Uložená místa": "Saved places",
  "Uložené předpovědi": "Saved forecasts",
  "Ukládají se samy pro oblíbená a naposledy otevřená místa. Hodí se bez připojení nebo při výpadku.":
    "Saved automatically for your favourites and recently opened places. Handy offline or during an outage.",
  "Další uložená místa": "Other saved places",
  "Žádná uložená předpověď tu zatím není.": "There’s no saved forecast yet.",
  "Webkamery v okolí": "Nearby webcams",
  "Otevřít na Windy": "Open on Windy",
  živě: "live",
  Webkamery: "Webcams",
  "Webkamery v okolí zobrazené na mapě (zdroj Windy).":
    "Nearby webcams shown on the map (source: Windy).",
  "Načítám webkamery…": "Loading webcams…",
  "V okolí nejsou žádné webkamery.": "No webcams nearby.",
  "Moje poloha": "My location",
  "Webkamery poskytuje": "Webcams provided by",
  "přidat webkameru": "add a webcam",
  "Dejte mi vědět": "Let me know",
  ", jak se vám líbí.": " how you like it.",
  "Odkaz zkopírován": "Link copied",
  "Sdílet odkaz": "Share link",
  Aktualizováno: "Updated",
  "Nainstalovat aplikaci": "Install app",
  "Nainstalovat do telefonu": "Install on your phone",
  "V Safari klepni na": "In Safari tap",
  Sdílet: "Share",
  Zvol: "Choose",
  "Přidat na plochu": "Add to Home Screen",
  "Potvrď „Přidat“ – appka bude na ploše jako ikona.":
    "Confirm “Add” – the app appears on your Home Screen as an icon.",
  "Otevři menu prohlížeče": "Open the browser menu",
  "Potvrď – appka se přidá mezi aplikace.":
    "Confirm – the app is added to your apps.",
  "právě teď": "just now",
  "před {n} min": "{n} min ago",
  "Data: Open-Meteo (CC BY 4.0)": "Data: Open-Meteo (CC BY 4.0)",
  "Počasí – {name}": "Weather – {name}",
  "Sdílené místo": "Shared place",
  jazyk: "language",

  // tiers
  horko: "hot",
  teplo: "warm",
  akorát: "just right",
  chladno: "cool",
  zima: "cold",
  mráz: "freezing",

  // weather codes
  Jasno: "Clear",
  "Skoro jasno": "Mostly clear",
  Polojasno: "Partly cloudy",
  Zataženo: "Overcast",
  Mlha: "Fog",
  "Mrznoucí mlha": "Freezing fog",
  "Slabé mrholení": "Light drizzle",
  Mrholení: "Drizzle",
  "Silné mrholení": "Heavy drizzle",
  "Mrznoucí mrholení": "Freezing drizzle",
  "Silné mrznoucí mrholení": "Heavy freezing drizzle",
  "Slabý déšť": "Light rain",
  Déšť: "Rain",
  Liják: "Downpour",
  "Vydatný déšť": "Heavy rain",
  "Mrznoucí déšť": "Freezing rain",
  "Silný mrznoucí déšť": "Heavy freezing rain",
  "Slabé sněžení": "Light snow",
  Sněžení: "Snow",
  "Vydatné sněžení": "Heavy snow",
  "Sněhová zrna": "Snow grains",
  "Slabé přeháňky": "Light showers",
  Přeháňky: "Showers",
  "Silné přeháňky": "Heavy showers",
  "Sněhové přeháňky": "Snow showers",
  "Silné sněhové přeháňky": "Heavy snow showers",
  Bouřka: "Thunderstorm",
  "Bouřka s kroupami": "Thunderstorm with hail",
  "Silná bouřka s kroupami": "Severe thunderstorm with hail",
  Neznámé: "Unknown",

  // meteogram data labels
  Teplota: "Temperature",
  "Pocitová teplota": "Feels-like",
  Srážky: "Precipitation",
  Vítr: "Wind",
  Oblačnost: "Cloud cover",
  Vlhkost: "Humidity",
  "Rosný bod": "Dew point",
  Tlak: "Pressure",
  "Zobrazení dat": "Data display",
  Oblečení: "Clothing",
  "Co si vzít na sebe hodinu po hodině. Osa je pocitová teplota upravená podle aktivity (v pohybu je člověku tepleji), vodorovné pásy ukazují, kdy se doporučení mění.":
    "What to wear hour by hour. The axis is the apparent temperature adjusted for your activity (moving keeps you warmer); the horizontal bands show when the recommendation changes.",
  "V pohybu je člověku tepleji. Aktivita posune pocitovou teplotu, ze které se oblečení skládá (sdílí se s kartou „Co si vzít na sebe“).":
    "Moving keeps you warmer. Activity shifts the apparent temperature the outfit is built from (shared with the “What to wear” card).",
  oblečení: "outfit",
  Krém: "Sunscreen",
  "Nastavení meteogramu": "Meteogram settings",
  "Graf zůstane zobrazený nastálo, hodnota se ukáže nad grafy. Klepnutím na hodnotu nebo název uvidíš jen její graf, dalším klepnutím se vrátíš zpět.":
    "A chart stays visible permanently, a value shows above the charts. Tap a value or a name to see only its chart, tap again to go back.",
  Graf: "Chart",
  Hodnota: "Value",
  "Počet dní": "Number of days",
  "Počet zobrazených dní": "Number of displayed days",
  "Rozlišit den a noc": "Show day and night",
  "Délka dne během roku": "Daylight length over the year",
  "Kolik hodin je za den světlo (od východu do západu Slunce) v průběhu roku. Svislá čára je vybraný den, čísla dole jsou měsíce.":
    "How many hours of daylight (sunrise to sunset) there are through the year. The vertical line is the selected day, the numbers below are months.",
  "prodlužuje se o {n} min/den": "getting longer by {n} min/day",
  "zkracuje se o {n} min/den": "getting shorter by {n} min/day",
  "nejdelší den v roce": "longest day of the year",
  "nejkratší den v roce": "shortest day of the year",
  "Historický normál (30 let)": "Historical normal (30 yr)",
  Normál: "Normal",
  "Načítám…": "Loading…",
  "Historický normál se nepodařilo načíst. Zkus to prosím znovu.":
    "Couldn’t load the historical normal. Please try again.",
  "Průměrná teplota pro daný den z let 2010–2024 (NASA POWER).":
    "Average temperature for the given day from 2010–2024 (NASA POWER).",
  Průměr: "Average",
  "Průměr 2010–2024": "Average 2010–2024",
  "Aktuální průměr": "Current average",
  Odchylka: "Anomaly",
  "Průměr předpovědi pro tento den.": "Forecast average for this day.",
  "Odchylka od historického normálu.": "Anomaly from the historical normal.",
  "Porovnat modely (multimód)": "Compare models (multi)",
  Vše: "All",
  Zrušit: "Clear",
  "Porovnání modelů není u oblačnosti dostupné.":
    "Model comparison isn’t available for cloud cover.",
  "Pro {label} meteogram není k dispozici – hodinová data sahají jen několik dní dopředu.":
    "The meteogram isn’t available for {label} – hourly data only reaches a few days ahead.",
  vysoká: "high",
  střední: "medium",
  nízká: "low",
  Jistota: "Certain",
  Možná: "Maybe",
  Nevíme: "Unsure",
  Nejisté: "Uncertain",
  "Shoda modelů": "Model agreement",
  "Zatím nemáme s čím porovnat.": "Nothing to compare yet.",
  "Modely se shodují. Denní maxima se liší jen o ~{n}° – předpovědi lze věřit.":
    "The models agree. The day’s highs differ by only ~{n}° – the forecast is trustworthy.",
  "Modely se mírně rozcházejí (~{n}°). Ber to s rezervou.":
    "The models diverge a little (~{n}°). Take it with a grain of salt.",
  "Modely se rozcházejí (~{n}°). Ber to jako hrubý odhad.":
    "The models diverge (~{n}°). Treat it as a rough guess.",
  "Modely se neshodují (~{n}°). Ber to jako hrubý odhad.":
    "The models disagree (~{n}°). Treat it as a rough guess.",
  "Výstrahy ČHMÚ": "ČHMÚ weather alerts",
  Výstrahy: "Warnings",
  "Počet výstrah": "Number of warnings",
  Teď: "Now",
  Now: "Now",
  "Automaticky = Open-Meteo vybírá nejvhodnější model podle lokality (v ČR obvykle ICON-D2/ICON-EU pro první dny, ECMWF pro vzdálenější).":
    "Automatic = Open-Meteo picks the most suitable model by location (in Czechia usually ICON-D2/ICON-EU for the first days, ECMWF for later ones).",
  "„Automaticky“ volí nejlepší model dle lokality (v ČR ICON, pro vzdálenější dny ECMWF).":
    "“Automatic” picks the best model by location (ICON in Czechia, ECMWF for later days).",
  "Zobrazit graf teploty": "Show temperature chart",
  "Zobrazit graf pocitové teploty": "Show feels-like chart",
  "Zobrazit graf srážek": "Show precipitation chart",
  "Zobrazit graf větru": "Show wind chart",
  "Zobrazit graf sněhu": "Show snow chart",
  sníh: "snow",
  "sníh (+{n} cm/h)": "snow (+{n} cm/h)",
  "Výška sněhu na zemi (cm) a nahoře nový sníh po hodinách s denním součtem. Je to odhad modelu, v terénu se může lišit.":
    "Snow depth on the ground (cm), with hourly new snow and daily totals at the top. It’s a model estimate and may differ on site.",
  // Stav sněhu
  "Stav sněhu": "Snow conditions",
  "Odkud je stav sněhu": "Where snow conditions come from",
  "Výška sněhu je odhad předpovědního modelu, ne měření. Na hřebenech, v závětří a na sjezdovkách může být výrazně jiná.":
    "Snow depth is a forecast model estimate, not a measurement. It can be very different on ridges, in sheltered spots and on ski slopes.",
  "Jestli je sníh prašan, mokrý nebo zmrzlý, odhadujeme z teplot a nového sněhu za posledních 24 hodin. Nejde o lavinovou předpověď.":
    "Whether the snow is powdery, wet or frozen is estimated from temperatures and new snow over the last 24 hours. This is not an avalanche forecast.",
  "Výška není známá": "Depth unknown",
  "Zvolený model výšku sněhu nedodává, jen nový sníh.":
    "The selected model doesn’t provide snow depth, only new snow.",
  "Nový za 24 h": "New in 24 h",
  "Napadne do 3 dnů": "New in next 3 days",
  "Výška za 3 dny": "Depth in 3 days",
  "beze změny": "no change",
  "Nejvíc v předpovědi": "Forecast peak",
  "Bez sněhu": "No snow",
  "Na zemi teď sníh neleží.": "There’s no snow on the ground.",
  Poprašek: "Dusting",
  "Sníh sotva zakrývá zem.": "Snow barely covers the ground.",
  "Mokrý, taje": "Wet, melting",
  "Je nad nulou, sníh těžkne a ubývá.":
    "It’s above freezing, so the snow is getting heavy and melting.",
  Prašan: "Powder",
  "Čerstvý a suchý, napadl v mrazu.": "Fresh and dry, it fell below freezing.",
  Čerstvý: "Fresh",
  "Za poslední den napadl nový sníh.": "New snow fell over the last day.",
  "Zmrzlý, tvrdý": "Frozen, hard",
  "Přes den povolil a znovu zmrzl, může klouzat.":
    "It thawed and froze again, so it may be slippery.",
  Vlhký: "Damp",
  "Teplota je kolem nuly, sníh se lepí.":
    "It’s around freezing, so the snow is sticky.",
  Ulehlý: "Settled",
  "Drží mráz a nového sněhu moc nepřibylo.":
    "It’s staying below freezing with little new snow.",
  "Zobrazit graf oblačnosti": "Show cloud cover chart",
  "Zobrazit graf vlhkosti": "Show humidity chart",
  "Zobrazit graf rosného bodu": "Show dew point chart",
  "Zobrazit graf tlaku": "Show pressure chart",
  "Zobrazit graf UV indexu": "Show UV index chart",
  "Zobrazit více": "Show more",
  "Zobrazit méně": "Show less",
  Starší: "Older",
  Přejmenovat: "Rename",
  "Přejmenovat {name}": "Rename {name}",
  "Nový název": "New name",
  Uložit: "Save",
  "Zrušit úpravu": "Cancel",
  "Zobrazené dny v meteogramu": "Days shown in the meteogram",
  "Načíst starší týden": "Load older week",
  "Načíst starší týden historie": "Load an older week from history",
  "Starší historii se teď nepodařilo načíst. Zkuste to znovu.":
    "Couldn't load older history right now. Please try again.",
  vysoké: "high",
  "velmi vysoké": "very high",
  silný: "strong",
  přívalový: "torrential",
  "velmi silný": "very strong",
  dusno: "muggy",
  "velmi dusno": "very muggy",
  "hrozí mlha": "fog likely",
  mlha: "fog",
  "Intenzita UV záření ze slunce. Vrcholí kolem poledne. Od hodnoty 3 se doporučuje ochrana (krém, brýle), od 6 je vysoká a od 8 velmi vysoká.":
    "Intensity of UV radiation from the sun. Peaks around noon. From 3 protection is advised (sunscreen, sunglasses), from 6 it's high and from 8 very high.",
  "bez mraků": "clear sky",
  "UV bez oblačnosti": "UV without clouds",
  "Obnovuji…": "Refreshing…",
  pocitově: "feels like",
  teplota: "temperature",
  "srážky ({prob} %)": "precipitation ({prob} %)",
  "vítr (nárazy {g} m/s)": "wind (gusts {g} m/s)",
  "vítr od {dir}": "wind from {dir}",
  oblačnost: "cloud cover",
  vlhkost: "humidity",
  "rosný bod": "dew point",
  tlak: "pressure",
  Meteogram: "Meteogram",
  "{prob}% šance": "{prob}% chance",
  "0% šance": "0% chance",

  // WhatToWear + OutfitTester
  "Co si vzít na sebe": "What to wear",
  "Jak to počítám": "How I calculate it",
  "Podle pocitové teploty {min}–{max}°": "Based on feels-like {min}–{max}°",
  Triko: "T-shirt",
  "Triko (dlouhý rukáv)": "Long-sleeve tee",
  "spodní vrstva": "base layer",
  "{a}–{b} °C – přechodná vrstva": "{a}–{b} °C – transitional layer",
  Kraťasy: "Shorts",
  "Dlouhé kalhoty": "Long trousers",
  "Lehké kalhoty": "Light trousers",
  "Teplé kalhoty": "Warm trousers",
  Košile: "Shirt",
  "Bez bundy": "No jacket",
  "Přechodná bunda": "Mid-season jacket",
  Sandály: "Sandals",
  Tenisky: "Sneakers",
  "Uzavřené boty": "Closed shoes",
  "Zimní boty": "Winter boots",
  "Čepice, šála, rukavice": "Hat, scarf, gloves",
  Netřeba: "Not needed",
  Nic: "None",
  Brýle: "Sunglasses",
  "Kšiltovka + krém": "Cap + sunscreen",
  Mikina: "Hoodie",
  "Teplý svetr": "Warm sweater",
  "Zimní bunda": "Winter coat",
  Čepice: "Beanie",
  Šála: "Scarf",
  Rukavice: "Gloves",
  "Peřová vesta": "Down vest",
  "Peřová bunda": "Down jacket",
  "drží jádro v teple": "keeps your core warm",
  "zateplí i ruce": "warms your arms too",
  Deštník: "Umbrella",
  "Nepromokavá bunda": "Waterproof jacket",
  "Pevné boty": "Sturdy boots",
  Větrovka: "Windbreaker",
  Kšiltovka: "Cap",
  "Sluneční brýle": "Sunglasses",
  "Opalovací krém": "Sunscreen",
  "na ráno a večer": "for morning and evening",
  "pro jistotu": "just in case",
  "s kapucí": "with a hood",
  neprofoukne: "windproof",
  určitě: "definitely",
  "spíš ano": "likely",
  možná: "maybe",
  "spíš ne": "unlikely",
  Pocitově: "Feels like",
  až: "to",
  "bez srážek": "no rain",
  vítr: "wind",
  "silné slunce": "strong sun",
  Ráno: "Morning",
  Odpoledne: "Afternoon",
  Večer: "Evening",
  "Bude horko – obleč se lehce": "It’ll be hot – dress light",
  "Příjemně teplo": "Pleasantly warm",
  "Akorát – nic extrémního": "Just right – nothing extreme",
  "Spíš chladno": "Rather cool",
  "Zima – pořádně se obleč": "Cold – dress warmly",
  "Mrzne – navlékni vrstvy": "Freezing – layer up",
  "Vezmi si deštník, může pršet": "Take an umbrella, it may rain",
  "Bude foukat – vezmi větrovku": "It’ll be windy – take a windbreaker",
  "Praží slunce – chraň se před UV": "Strong sun – protect against UV",
  "Pocitová teplota (max)": "Feels-like (max)",
  "Pocitová teplota (min)": "Feels-like (min)",
  "Srážky za den": "Precipitation per day",
  "Pravděpodobnost srážek": "Precipitation probability",
  "Vítr (max)": "Wind (max)",
  "UV index": "UV index",
  Podmínky: "Conditions",
  Aktivita: "Activity",
  Sedím: "Sitting",
  Chodím: "Walking",
  Běhám: "Running",
  "Aktivita posouvá pocitovou teplotu: pohyb hřeje, klid ochlazuje.":
    "Activity shifts the feels-like temperature: moving warms you, resting cools you.",
  "Doporučení platí na celý (bdělý) den, ne na jednu hodinu. Teplota vychází z pocitové (ne reálné): hlavní vrstvu určí denní maximum, minimum přidá vrstvu navíc na chladnější ráno a večer. Déšť se počítá z denních hodin 6–22 (noční se neřeší, kromě vydatných srážek z celodenního úhrnu), vítr a UV jsou denní maxima.":
    "The recommendation covers the whole waking day, not a single hour. Temperature is based on feels-like (not the real one): the daily high sets the main layer, while the low adds an extra layer for cooler mornings and evenings. Rain is computed from daytime hours 6–22 (night is ignored, except heavy rain based on the full-day total); wind and UV are daily maxima.",
  // Meteogram – vysvětlivky typů
  "Vysvětlivky u typů": "Explanations for types",
  "Teplota vzduchu ve stínu (2 m nad zemí). Základ pro plánování dne.":
    "Air temperature in the shade (2 m above ground). The basis for planning your day.",
  "Jak teplo/zima reálně je – zohledňuje vítr, vlhkost a slunce. Pro oblečení spolehlivější než samotná teplota.":
    "How warm/cold it actually feels – accounts for wind, humidity and sun. More reliable for clothing than temperature alone.",
  "Množství srážek (mm) a pravděpodobnost. Napoví, jestli a jak moc bude pršet.":
    "Precipitation amount (mm) and probability. Tells you whether and how much it will rain.",
  "Rychlost větru a nárazy. Silný vítr zesiluje pocit chladu a komplikuje cyklistiku či deštník.":
    "Wind speed and gusts. Strong wind intensifies the feeling of cold and complicates cycling or using an umbrella.",
  "Pokrytí oblohy mraky (%). Nízké hodnoty = jasno a víc slunce (a v noci chladněji).":
    "Sky cloud cover (%). Low values = clear skies and more sun (and colder at night).",
  "Relativní vlhkost vzduchu (%). Vysoká v teple je dusno, v zimě zvyšuje pocit chladu; kolem 100 % hrozí mlha nebo rosa.":
    "Relative humidity (%). High in warm weather feels muggy, in winter it increases the feeling of cold; near 100 % fog or dew is likely.",
  "Teplota, při níž vzduch nasytí vlhkost. Čím blíž je teplotě, tím dusněji je a tím spíš vznikne mlha/rosa. Nad ~16 °C bývá dusno.":
    "The temperature at which air becomes saturated. The closer it is to the temperature, the muggier it feels and the more likely fog/dew is. Above ~16 °C it tends to feel muggy.",
  "Tlak vzduchu. Klesající tlak často předchází zhoršení počasí (déšť, vítr), rostoucí naopak vyjasnění a klid.":
    "Air pressure. Falling pressure often precedes worsening weather (rain, wind), while rising pressure means clearing and calm.",
  // Upozornění na počasí (notifikace)
  "Upozornění na počasí": "Weather alerts",
  "Začne pršet": "Rain will start",
  "Začne sněžit": "Snow will start",
  "Teplota klesne pod": "Temperature drops below",
  "Teplota vystoupá nad": "Temperature rises above",
  "Vítr zesílí nad": "Wind rises above",
  Ochlazení: "Cooling down",
  "Vysoká teplota": "High temperature",
  "Silný vítr": "Strong wind",
  "do {n} h": "within {n} h",
  do: "within",
  "{n} h": "{n} h",
  "Teplota klesne pod {t} °C": "Temperature below {t} °C",
  "Teplota vystoupá nad {t} °C": "Temperature above {t} °C",
  "Vítr zesílí nad {t} m/s": "Wind above {t} m/s",
  "Do {m} min začne pršet – {loc}": "Rain starts in {m} min – {loc}",
  "Kolem {t} začne pršet – {loc}": "Rain starts around {t} – {loc}",
  "Právě je {v} °C – {loc}": "It’s {v} °C now – {loc}",
  "Kolem {t} klesne na {v} °C – {loc}": "Around {t} it drops to {v} °C – {loc}",
  "Kolem {t} vystoupá na {v} °C – {loc}":
    "Around {t} it rises to {v} °C – {loc}",
  "Právě fouká až {v} m/s – {loc}": "Gusts up to {v} m/s now – {loc}",
  "Kolem {t} vítr až {v} m/s – {loc}": "Around {t} gusts up to {v} m/s – {loc}",
  "Právě sněží – {loc}": "It’s snowing now – {loc}",
  "Kolem {t} bude sněžit – {loc}": "Snow around {t} – {loc}",
  "Tento prohlížeč notifikace nepodporuje. Na iPhonu appku nejdřív přidej na plochu.":
    "This browser doesn’t support notifications. On iPhone, add the app to your home screen first.",
  "Notifikace jsou zakázané. Povol je v nastavení prohlížeče pro tuto stránku.":
    "Notifications are blocked. Enable them in your browser settings for this site.",
  "Nejdřív povol zobrazování notifikací.": "First allow showing notifications.",
  "Povolit notifikace": "Enable notifications",
  "Zatím žádná pravidla. Přidej si první níže.":
    "No rules yet. Add your first one below.",
  "Zapnout/vypnout": "Toggle on/off",
  "Smazat pravidlo": "Delete rule",
  "Přidat pravidlo": "Add rule",
  "Zkušební upozornění": "Test alert",
  "Takto bude upozornění vypadat.": "This is how an alert will look.",
  "Poslat zkušební notifikaci": "Send a test notification",
  "Poslat zkušební notifikaci ({n} s)": "Send a test notification ({n} s)",
  "Přepni se z aplikace…": "Switch away from the app…",
  "Notifikaci pošlu za {n} s – přepni se z aplikace.":
    "Sending in {n} s – switch away from the app.",
  "Začne pršet (≥ {t} mm/h)": "Rain starts (≥ {t} mm/h)",
  "Notifikace odeslána. Když ji nevidíš, zkontroluj oprávnění v systému a prohlížeči.":
    "Notification sent. If you don’t see it, check permissions in your system and browser.",
  "Bez povolení nelze notifikaci zobrazit.":
    "A notification can’t be shown without permission.",
  "Funguje, jen když máš appku otevřenou (i na pozadí). Když ji úplně zavřeš, nic nepřijde – web to negarantuje.":
    "It only works while the app is open (including in the background). If you fully close it, nothing will arrive – the web can’t guarantee that.",
  "Vyhodnocené podmínky": "Evaluated conditions",
  "Oblečení se skládá podle pocitové teploty, na kterou pak navazují srážky, vítr, sníh a UV. Aktivní podmínky (zeleně) přidávají další kusy.":
    "The outfit is built from the feels-like temperature, then precipitation, wind, snow and UV are layered on. Active conditions (green) add more items.",
  "Zeleně zvýrazněné kusy plynou z právě nastavených hodnot. Prahy jsou vztažené k pocitové teplotě (max/min), ne k reálné.":
    "Items highlighted in green follow from the current values. Thresholds are relative to the feels-like temperature (max/min), not the actual one.",
  "Základní vrstva podle pocitové teploty (max)":
    "Base layer by feels-like temperature (max)",
  "Doplňky podle podmínek": "Extras by conditions",
  "teplo a víc – max ≥ {t} °C": "warm and up – max ≥ {t} °C",
  "akorát a chladněji – max < {t} °C": "mild and cooler – max < {t} °C",
  "max ≥ {t} °C": "max ≥ {t} °C",
  "chladno ({a}–{b} °C) nebo chladnější ráno/večer":
    "cool ({a}–{b} °C) or cooler morning/evening",
  "zima a níž – max < {t} °C": "cold and below – max < {t} °C",
  "max < {t} °C nebo sníh": "max < {t} °C or snow",
  "mráz – max < {t} °C": "freezing – max < {t} °C",
  "Peřové vrstvy podle aktivity": "Down layers by activity",
  "chladno a pohyb – zahřeje jádro, ruce nechá dýchat":
    "cool and moving – warms the core, lets arms breathe",
  "zima nebo klid (sezení) – plné zateplení s rukávy":
    "cold or resting (sitting) – full insulation with sleeves",
  "teplo a víc – max ≥ 22 °C": "warm and up – max ≥ 22 °C",
  "akorát a chladněji – max < 22 °C": "mild and cooler – max < 22 °C",
  "max ≥ 16 °C": "max ≥ 16 °C",
  "chladno (9–15 °C), nebo min < 15 °C / akorát den do 20 °C":
    "cool (9–15 °C), or min < 15 °C / mild day up to 20 °C",
  "zima a níž – max < 9 °C": "cold and below – max < 9 °C",
  "mráz – max < 2 °C": "freezing – max < 2 °C",
  "max < 9 °C nebo sníh": "max < 9 °C or snow",
  "déšť přes den – úhrn ≥ 1,5 mm, nebo ≥ 55 % a ≥ 0,5 mm":
    "rain during the day – total ≥ 1.5 mm, or ≥ 55 % and ≥ 0.5 mm",
  "déšť spolu s větrem nebo zimou": "rain together with wind or cold",
  "vítr ≥ 9 m/s": "wind ≥ 9 m/s",
  "sníh (sněžení, nebo max ≤ 1 °C se srážkami)":
    "snow (snowfall, or max ≤ 1 °C with precipitation)",
  "UV ≥ 6 a neprší": "UV ≥ 6 and no rain",
  "Déšť pravděpodobný": "Rain likely",
  "→ deštník / pláštěnka": "→ umbrella / raincoat",
  "→ určitě deštník + pláštěnka": "→ definitely umbrella + raincoat",
  Sníh: "Snow",
  "→ pevné boty a čepice": "→ sturdy boots and beanie",
  "→ větrovka / pláštěnka s kapucí": "→ windbreaker / hooded raincoat",
  "denní maximum pod 9 °C": "daytime high below 9 °C",
  Slunečno: "Sunny",
  "→ kšiltovka, brýle, krém": "→ cap, sunglasses, sunscreen",

  // HourlyForecast
  Výhled: "Forecast",
  "Nastavení výhledu": "Forecast settings",
  "Krok výhledu": "Forecast step",
  "Podrobnost výhledu": "Forecast detail",
  "Rozsah výhledu": "Forecast range",
  Den: "Day",
  Čas: "Time",
  "Vítr (m/s)": "Wind (m/s)",
  "{prob}% šance na déšť": "{prob}% chance of rain",

  // BestWindow
  "Dnes spíš nic moc – celý den buď prší, nebo fouká. Vezmi pláštěnku.":
    "Not great today – it rains or blows all day. Take a raincoat.",
  "Nejlepší okno na ven": "Best window to go out",

  // DayDetails
  "Další detaily": "More details",
  "Slunce a Měsíc": "Sun & Moon",
  "Ovzduší a UV": "Air & UV",
  "Východ / západ": "Sunrise / sunset",
  "Občanský soumrak": "Civil twilight",
  "Ráno / večer": "Morning / evening",
  Prach: "Dust",
  "Délka dne": "Daylight length",
  "Východ / západ slunce": "Sunrise / sunset",
  "UV index (max)": "UV index (max)",
  "Kvalita ovzduší": "Air quality",
  "Prach (PM2.5 / PM10)": "Dust (PM2.5 / PM10)",
  Pyl: "Pollen",
  nízký: "low",
  "Krém netřeba.": "No sunscreen needed.",
  "Při delším pobytu venku SPF 30.": "SPF 30 for longer time outdoors.",
  vysoký: "high",
  "Krém SPF 30+, brýle, stín v poledne.": "SPF 30+, sunglasses, shade at noon.",
  "velmi vysoký": "very high",
  "Vyhni se slunci 11–15 h, krém SPF 50.": "Avoid the sun 11–15h, SPF 50.",
  extrémní: "extreme",
  "Omez pobyt na slunci na minimum.": "Minimize time in the sun.",
  mírný: "mild",
  zvýšený: "elevated",
  Měsíc: "Moon",
  "osvětlení {n} %": "illuminated {n} %",
  nov: "new moon",
  "dorůstající srpek": "waxing crescent",
  "první čtvrť": "first quarter",
  "dorůstající měsíc": "waxing gibbous",
  úplněk: "full moon",
  "couvající měsíc": "waning gibbous",
  "poslední čtvrť": "last quarter",
  "couvající srpek": "waning crescent",
  "Zlatá hodinka": "Golden hour",
  večer: "evening",
  Bouřky: "Thunderstorms",
  "Riziko bouřek": "Storm risk",
  "Bez bouřek": "No storms",
  "Bouřky možné": "Storms possible",
  "Bouřky pravděpodobné": "Storms likely",
  "Silné bouřky": "Severe storms",
  "Bouřky s krupobitím": "Storms with hail",
  "mezi {a} a {b}": "between {a} and {b}",
  "možné kroupy": "hail possible",
  "energie CAPE {n} J/kg": "CAPE energy {n} J/kg",

  // Voda / povodně
  Voda: "Water",
  "Riziko povodní": "Flood risk",
  "průtok řek (GloFAS)": "river discharge (GloFAS)",
  "vrchol {d}: {n} m³/s": "peak {d}: {n} m³/s",
  normální: "normal",
  "mírně zvýšené": "slightly elevated",
  zvýšené: "elevated",

  // Barvy oblohy / duha (Acme Labs)
  "Barvy západu": "Sunset colors",
  mdlé: "dull",
  obyčejné: "ordinary",
  pěkné: "nice",
  parádní: "stunning",
  "odhad z oblačnosti": "estimate from cloud cover",
  "šance na duhu ráno": "rainbow chance in the morning",
  "šance na duhu večer": "rainbow chance in the evening",

  // Alternativní předpovědi v meteogramu
  "Alternativní předpovědi": "Alternate predictions",
  "Srážky v grafu": "Rain in the chart",
  "Nastavení grafu": "Chart settings",
  "Plocha ukazuje rozpětí světových modelů v danou hodinu. Úzká = shoda, široká = modely se rozcházejí a předpověď je méně jistá.":
    "The area shows the range of global models at each hour. Narrow = agreement, wide = models diverge and the forecast is less certain.",

  // airQuality
  Olše: "Alder",
  Bříza: "Birch",
  Trávy: "Grasses",
  Ambrózie: "Ragweed",
  Výborné: "Excellent",
  Dobré: "Good",
  Zhoršené: "Moderate",
  Špatné: "Poor",
  "Velmi špatné": "Very poor",
  Extrémní: "Extreme",
  "velmi vysoká": "very high",

  // DaySelector
  Zítra: "Tomorrow",
  Včera: "Yesterday",
  "Načíst předchozí den": "Load previous day",
  "Předchozí den": "Previous day",
  "Další den": "Next day",
  "Načíst další den historie": "Load one more day of history",
  "Načíst další dny": "Load more days",
  "Přizpůsobit obsah": "Customize content",
  "Přepnout režim (systém/světlý/tmavý)": "Switch mode (system/light/dark)",
  "Podle systému": "System",
  "Světlý režim": "Light mode",
  "Tmavý režim": "Dark mode",
  "Přetáhni sekce za úchyt a seřaď je. Skryté můžeš zase přidat.":
    "Drag sections by the handle to reorder them. You can add hidden ones back.",
  "Vše skryto – přidej sekce níže.": "Everything hidden – add sections below.",
  "Skryté sekce": "Hidden sections",
  Odebrat: "Remove",
  Přidat: "Add",
  Přetáhnout: "Drag",
  Souhrn: "Summary",
  "Obvyklé počasí": "Typical weather",
  "Počasí během roku": "Weather through the year",
  "Odkud jsou průměrné hodnoty": "Where the averages come from",
  "Průměr z let 2010–2024 (NASA POWER). Deštivý den = aspoň 1 mm srážek, slunečný den = oblačnost pod 50 %. Hodí se, když plánuješ výlet na konkrétní měsíc.":
    "Average from 2010–2024 (NASA POWER). A wet day is at least 1 mm of precipitation, a sunny day is cloud cover below 50%. Useful when you’re planning a trip for a given month.",
  "Obvyklé počasí se nepodařilo načíst. Zkus to prosím znovu.":
    "Couldn’t load typical weather. Please try again.",
  "Počasí během roku se nepodařilo načíst. Zkus to prosím znovu.":
    "Couldn’t load weather through the year. Please try again.",
  Porovnat: "Compare",
  "Porovnat s místem": "Compare with a place",
  "Zrušit porovnání": "Stop comparing",
  "Změnit porovnávané místo": "Change compared place",
  "Přidat místo ke srovnání": "Add a place to compare",
  "Odebrat ze srovnání": "Remove from comparison",
  "Odebrat {name} ze srovnání": "Remove {name} from comparison",
  "Některá porovnávaná místa se nepodařilo načíst.":
    "Couldn’t load some of the compared places.",
  "Porovnávané místo se nepodařilo načíst.":
    "Couldn’t load the compared place.",
  "Sloupce ve srovnání": "Comparison columns",
  "{place} {when} jako": "{place} {when} is like",
  "{place} {when}: žádný podobný měsíc": "{place} {when}: no similar month",
  "Žádný podobný měsíc": "No similar month",
  "Vybrat jako výchozí ke srovnání měsíců":
    "Use as the source for similar months",
  Pocit: "Feel",
  "Průměr denních minim za měsíc (2010–2024). Není to teplota jen v noci, ale typické nejnižší hodnoty.":
    "Monthly mean of daily minima (2010–2024). Not night-only temperature — the typical lowest values.",
  "Průměr denních maxim za měsíc (2010–2024). Typická odpolední teplota.":
    "Monthly mean of daily maxima (2010–2024). Typical afternoon temperature.",
  "Průměrný úhrn srážek za celý měsíc v milimetrech (déšť i sníh).":
    "Average monthly precipitation total in millimetres (rain and snow).",
  "Kolik dní v měsíci v průměru naprší aspoň 1 mm.":
    "How many days a month typically see at least 1 mm of precipitation.",
  "Kolik dní v měsíci v průměru má oblačnost pod 50 %.":
    "How many days a month typically have cloud cover below 50%.",
  "Orientační pocit podle průměrného denního maxima — horko, teplo, příjemně, svěží, chladno, studeno nebo mrazivo.":
    "A rough feel from the mean daily maximum — hot, warm, pleasant, fresh, chilly, cold or freezing.",
  Horko: "Hot",
  Teplo: "Warm",
  Příjemně: "Pleasant",
  Svěží: "Fresh",
  Chladno: "Chilly",
  Studeno: "Cold",
  Mrazivo: "Freezing",
  "{n} slunečných dní": "{n} sunny days",
  "Zkusit znovu": "Try again",
  "Vybrat měsíc": "Choose month",
  "teplota den / noc": "day / night temperature",
  srážky: "rain",
  "noc / den": "night / day",
  Noc: "Night",
  "Deštivých dní": "Rainy days",
  "Slunečných dní": "Sunny days",
  "{n} deštivých dní": "{n} wet days",
  "sníh {n} cm": "snow {n} cm",
  "{n} dní": "{n} days",
  dní: "days",
  "{n} h slunce denně": "{n} h of sun a day",
  "slunečných dní": "sunny days",
  "{in} tu ve dne bývá kolem {max}°, v noci {min}°. Prší zhruba {rain} dní ({mm} mm) a slunečných dní je asi {sun}.":
    "{in}, days are around {max}°, nights {min}°. About {rain} wet days ({mm} mm) and {sun} sunny days.",
  "Co na sebe": "What to wear",
  Biopředpověď: "Bio forecast",
  "Co je biopředpověď": "What is the bio forecast",
  "Shrnuje, jak náročné bude počasí pro tělo – teplo, chlad, výkyvy tlaku a další faktory. Hodí se pro plánování venku, sportu nebo pokud jste na počasí citlivější.":
    "Summarises how demanding the weather will be on your body – heat, cold, pressure swings and other factors. Useful for planning outdoor activities, sport, or if you’re weather-sensitive.",
  "Počítáme index biotropie podle modelu ČHMÚ BMP IIIc – součet bodů za meteorologické jevy (teplota, tlak, vítr, vlhkost…).":
    "We compute the biotropy index using the ČHMÚ BMP IIIc model – points summed for meteorological factors (temperature, pressure, wind, humidity…).",
  "Pro vaši polohu zhruba oblast {n} z 7 regionů ČHMÚ.":
    "For your location, roughly region {n} of 7 ČHMÚ areas.",
  "Nejde o oficiální produkt ČHMÚ – oficiální předpověď zohledňuje i synoptickou situaci a regionální posouzení meteorologů.":
    "Not an official ČHMÚ product – the official forecast also includes synoptic conditions and regional meteorologist assessment.",
  "mírná zátěž": "mild load",
  "střední zátěž": "moderate load",
  "vysoká zátěž": "high load",
  bodů: "pts",
  "Tepelná zátěž": "Heat load",
  "bez výrazné tepelné zátěže": "no significant thermal load",
  "silné vedro": "extreme heat",
  vedro: "heat",
  "chladno až mráz": "cold to frost",
  "Skupina B5 modelu BMP – vysoká tepelná zátěž.":
    "BMP group B5 – high thermal load.",
  "Skupina B4 modelu BMP – zvýšená tepelná zátěž.":
    "BMP group B4 – increased thermal load.",
  "Skupina B1-d modelu BMP.": "BMP group B1-d.",
  "Chladné podmínky – skupiny B2/B3 modelu BMP.":
    "Cold conditions – BMP groups B2/B3.",
  "Teplotní kritéria BMP nejsou splněna.": "BMP temperature criteria not met.",
  "Index biotropie podle modelu ČHMÚ BMP IIIc pro oblast {n} – orientačně pro zvolené místo.":
    "Biotropy index per ČHMÚ BMP IIIc model for region {n} – approximate for the selected place.",
  "Index biotropie podle modelu ČHMÚ BMP IIIc – orientačně pro zvolené místo.":
    "Biotropy index per ČHMÚ BMP IIIc model – approximate for the selected place.",
  "Bez splněných kritérií modelu BMP IIIc.": "No BMP IIIc model criteria met.",
  "Nejde o oficiální BMP ČHMÚ – počítáme index lokálně z předpovědi; oficiální předpověď zohledňuje i synoptickou situaci a 7 regionálních oblastí.":
    "Not the official ČHMÚ BMP – index computed locally from forecast; the official forecast also includes synoptic assessment and 7 regional areas.",
  "Model BMP IIIc na chmi.cz": "BMP IIIc model on chmi.cz",
  "Výměna vzduchové hmoty (fronta)": "Air-mass change (front)",
  "Pokles tlaku ≥ 10 hPa / 12 h": "Pressure drop ≥ 10 hPa / 12 h",
  "Teplotní amplituda ≥ 24 °C": "Temperature range ≥ 24 °C",
  "Min. relativní vlhkost ≤ 20 %": "Min. relative humidity ≤ 20%",
  "Max. relativní vlhkost ≤ 50 %": "Max. relative humidity ≤ 50%",
  "Min. teplota ≤ −11 °C": "Min. temperature ≤ −11 °C",
  "Vzestup teploty v 850 hPa ≥ 5 °C / 12 h":
    "850 hPa temperature rise ≥ 5 °C / 12 h",
  "Chladný den s mrazem (ØT ≤ 13 °C, Tmin < 0 °C)":
    "Cold day with frost (mean ≤ 13 °C, min < 0 °C)",
  "Chladný den bez mrazu (ØT ≤ 13 °C, Tmin ≥ 0 °C)":
    "Cold day without frost (mean ≤ 13 °C, min ≥ 0 °C)",
  "Vedro (Tmax ≥ 29 °C)": "Heat (max ≥ 29 °C)",
  "Silné vedro (Tmax ≥ 33 °C)": "Extreme heat (max ≥ 33 °C)",
  "Nárazy větru ≥ 25 m/s": "Wind gusts ≥ 25 m/s",
  "Překročení limitu SO₂ (350 µg/m³)": "SO₂ limit exceeded (350 µg/m³)",
  "Teplotní inverze ≥ 18 h": "Temperature inversion ≥ 18 h",

  // RadarMap
  "Nastavení radaru": "Radar settings",
  Zdroj: "Source",
  "ČHMÚ · ČR": "ČHMÚ · CZ",
  "RainViewer · svět": "RainViewer · world",
  Interval: "Interval",
  Vrstvy: "Layers",
  "Vrstva oblačnosti vyžaduje API klíč OpenWeatherMap.":
    "The cloud layer requires an OpenWeatherMap API key.",
  "Oblačnost = družice ČHMÚ (orientačně umístěná).":
    "Cloud cover = ČHMÚ satellite (approximate placement).",
  "Zavřít radar": "Close radar",
  "Radar není k dispozici": "Radar isn’t available",
  "Načítám radar…": "Loading radar…",
  "Načítám úhrn…": "Loading totals…",
  "Přednačítám snímky…": "Preloading frames…",
  minulost: "past",
  nyní: "now",
  předpověď: "forecast",
  teď: "now",
  "před {n} dny": "{n} days ago",
  "před {n} h": "{n} h ago",
  "za {n} h": "in {n} h",
  "za {n} min": "in {n} min",
  "Za posledním snímkem je predikce na {n} min – srážky se posouvají {v} km/h k {d}. Mraky jedou podle družice, ne podle radaru. Čím dál dopředu, tím průhlednější.":
    "The last frame is followed by a {n} min nowcast – rain moves {v} km/h towards {d}. Clouds follow the satellite, not the radar. The further ahead, the more transparent.",
  "Predikci spočítáme z posunu pole mezi dvěma posledními snímky – teď na ni nejsou data.":
    "The nowcast comes from the shift between the last two frames – there is no data for it right now.",
  Předpověď: "Forecast",
  "Předpověď srážek z modelu (Open-Meteo, ICON). Není to radar – ukazuje očekávaný vývoj na příštích 24 h.":
    "Model precipitation forecast (Open-Meteo, ICON). Not radar – shows the expected development over the next 24 h.",
  Úhrn: "Totals",
  Období: "Period",
  "Úhrn srážek z modelu Open-Meteo (mm za období).":
    "Precipitation totals from the Open-Meteo model (mm over the period).",
  "Úhrn srážek z radaru ČHMÚ (MERGE, mm za období).":
    "Precipitation totals from ČHMÚ radar (MERGE, mm over the period).",
  mm: "mm",
  "24 h": "24 h",
  "48 h": "48 h",
  "3 dny": "3 days",
  "7 dní": "7 days",
  "Poslední 2 dny": "Past 2 days",
  "Poslední 3 dny": "Past 3 days",
  "Posledních 7 dní": "Past 7 days",
  "Posledních 30 dní": "Past 30 days",
  "Příštích 7 dní": "Next 7 days",
  "predikce · {t}": "nowcast · {t}",
  Zmenšit: "Shrink",
  "Na celou obrazovku": "Fullscreen",
  "Zmenšit radar": "Shrink radar",
  "Radar na celou obrazovku": "Radar fullscreen",
  Pozastavit: "Pause",
  Přehrát: "Play",
  "Posuvník času radaru": "Radar time slider",

  // ReloadPrompt
  "Je dostupná nová verze aplikace.": "A new version of the app is available.",
  Aktualizovat: "Update",
  Později: "Later",
  "Aktualizovat aplikaci": "Update app",
  "Aktualizuji…": "Updating…",

  // Donate
  "Podpořit projekt": "Support the project",
  "QR kód pro platbu Bitcoin / Lightning":
    "Bitcoin / Lightning payment QR code",
  "Kopírovat adresu": "Copy address",
  Kopírovat: "Copy",
  Zkopírováno: "Copied",

  // SearchBar
  Zavřít: "Close",
  Zpět: "Back",
  "Hledat město nebo obec…": "Search city or town…",
  "Město, obec nebo GPS…": "City, town or GPS…",
  "Adresa, město nebo GPS…": "Address, city or GPS…",
  "Adresa, vrchol nebo GPS…": "Address, peak or GPS…",
  "Hledat město": "Search city",
  "GPS souřadnice": "GPS coordinates",
  "Zobrazit počasí pro tyto souřadnice": "Show weather for these coordinates",
  "Vybrat na mapě": "Pick on map",
  "Náhled mapy pro {name}": "Map preview for {name}",
  "Otevřít mapu pro {name}": "Open map for {name}",
  "Vybrat toto místo": "Select this place",
  Vymazat: "Clear",
  "Hledám…": "Searching…",
  Výsledky: "Results",
  "Nic nenalezeno": "Nothing found",
  vrchol: "peak",
  "Odebrat z oblíbených": "Remove from favorites",
  "Přidat do oblíbených": "Add to favorites",
  "Zjišťuji polohu…": "Locating…",
  "Použít moji polohu": "Use my location",
  "Aktuální místo": "Current place",
  "Oblíbená místa": "Favorite places",
  "Naposledy hledané": "Recently searched",
  "Zatím žádná. Vyhledej místo a přidej ho hvězdičkou.":
    "None yet. Search for a place and add it with the star.",
  "Odebrat {name}": "Remove {name}",

  "Pro tento den nemá model {model} předpověď – nejde dál než jeho horizont.":
    "The {model} model has no forecast for this day – it doesn't reach beyond its horizon.",
  "Přepnout na Automaticky": "Switch to Automatic",

  // models
  "Automaticky (nejlepší shoda)": "Automatic (best match)",
  "Météo-France (ARPEGE/AROME)": "Météo-France (ARPEGE/AROME)",
  "UK Met Office": "UK Met Office",
};

// Přeloží text podle aktuálního jazyka. Podporuje {placeholder} náhrady.
export function tr(
  key: string,
  vars?: Record<string, string | number>
): string {
  let out = currentLang === "en" ? EN[key] ?? key : key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      out = out.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
    }
  }
  return out;
}

interface LangCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
}

const LanguageContext = createContext<LangCtx>({
  lang: "cs",
  setLang: () => {},
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  // null = uživatel nezvolil → řídíme se systémem.
  const [stored, setStored] = useStoredState<Lang | null>("zmoknu.lang", null);
  const lang: Lang = stored ?? detectLang();

  // Nastav modulový jazyk ještě před renderem potomků, aby ho čisté funkce
  // (format.ts apod.) při tomto renderu četly správně.
  currentLang = lang;

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((l: Lang) => setStored(l), [setStored]);
  const value = useMemo(() => ({ lang, setLang }), [lang, setLang]);

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLang(): LangCtx {
  return useContext(LanguageContext);
}
