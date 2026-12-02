/**
 * Single i18n dictionary.
 * Croatian ('hr') is default; English ('en') is secondary.
 * Original fictional Adriatic harbor town: Luka Vala.
 */

export const SUPPORTED_LANGS = ['hr', 'en'];

export const DICTIONARY = {
  hr: {
    appTitle: 'Luka Vala',
    rotateTitle: 'Okreni telefon',
    rotateHint: 'Za vožnju obalom zakreni uređaj u vodoravni položaj.',
    loading: 'Učitavanje obalne šetnice…',
    speedUnit: 'km/h',
    pause: 'Pauza',
    pausedTitle: 'Pauza',
    resume: 'Nastavi vožnju',
    restart: 'Početna pozicija',
    lightingToNight: 'Noćna vožnja',
    lightingToGolden: 'Zlatni sat',
    languageToggle: 'Jezik: Hrvatski',
    installApp: 'Instaliraj aplikaciju',
    iosInstallTitle: 'Instalacija na iPhone / iPad',
    iosInstallSteps: 'Dodirni Dijeli u alatnoj traci Safarija, zatim odaberi Dodaj na početni zaslon.',
    close: 'Zatvori',
    steerLeft: 'Skreni lijevo',
    steerRight: 'Skreni desno',
    gas: 'Gas',
    brake: 'Kočnica',
    enterCar: 'Uđi',
    exitCar: 'Izađi',
    sprint: 'Trči',
    moveStick: 'Kretanje',
    lookArea: 'Pogled',
    offlineReady: 'Spremno za vožnju bez interneta',
    wantedLabel: 'Razina traženosti',
    walletLabel: 'Novac',
    bustedTitle: 'Uhićen!',
    escapedTitle: 'Umaknuo si!',
    finePrefix: 'Kazna',
    deliveryLabel: 'Dostava',
    deliveryGetInCar: 'Sjedi u auto',
    deliveryGotoPickup: 'Idi na preuzimanje',
    deliveryTurnaround: 'Slijedi rutu',
    deliveryDropoff: 'Dostavi pošiljku',
    deliveryPickupToast: 'Pošiljka preuzeta!',
    deliveryDoneToast: 'Dostavljeno!',
    deliveryFailTimeout: 'Vrijeme isteklo · Dostava neuspješna',
    deliveryFailBusted: 'Dostava neuspješna',
    minimapLabel: 'Karta kvarta',
    metersUnit: 'm',
    secondsUnit: 's',
    saveWarning: 'Spremanje nedostupno · Igra radi u memoriji',
    settingsBtn: 'Postavke',
    settingsTitle: 'Postavke',
    settingsBack: 'Natrag',
    soundToggleOn: 'Zvuk: Uključen',
    soundToggleOff: 'Zvuk: Isključen',
    exportSave: 'Izvezi napredak',
    importSave: 'Uvezi napredak',
    resetProgress: 'Obriši napredak',
    resetConfirmPrompt: 'Obrisati spremljeni napredak?',
    resetConfirmYes: 'Da, obriši',
    resetConfirmNo: 'Odustani',
    exportDone: 'Napredak izvezen',
    importDone: 'Napredak učitan',
    resetDone: 'Napredak obrisan',
    importErrMalformed: 'Neispravna JSON datoteka',
    importErrVersion: 'Nepodržana novija verzija spremanja',
    importErrMoney: 'Neispravan iznos novca u datoteci',
    importErrGeneric: 'Neispravna datoteka napretka',
  },
  en: {
    appTitle: 'Luka Vala',
    rotateTitle: 'Rotate your phone',
    rotateHint: 'Turn your device to landscape mode for the coastal drive.',
    loading: 'Loading harbor…',
    speedUnit: 'km/h',
    pause: 'Pause',
    pausedTitle: 'Paused',
    resume: 'Resume driving',
    restart: 'Reset position',
    lightingToNight: 'Night drive',
    lightingToGolden: 'Golden hour',
    languageToggle: 'Language: English',
    installApp: 'Install app',
    iosInstallTitle: 'Install on iPhone / iPad',
    iosInstallSteps: 'Tap Share in Safari toolbar, then choose Add to Home Screen.',
    close: 'Close',
    steerLeft: 'Steer left',
    steerRight: 'Steer right',
    gas: 'Gas',
    brake: 'Brake',
    enterCar: 'Enter',
    exitCar: 'Exit',
    sprint: 'Sprint',
    moveStick: 'Move',
    lookArea: 'Look',
    offlineReady: 'Ready to play offline',
    wantedLabel: 'Wanted level',
    walletLabel: 'Cash',
    bustedTitle: 'Busted!',
    escapedTitle: 'Escaped!',
    finePrefix: 'Fine',
    deliveryLabel: 'Delivery',
    deliveryGetInCar: 'Get in the car',
    deliveryGotoPickup: 'Go to pickup',
    deliveryTurnaround: 'Follow route',
    deliveryDropoff: 'Deliver cargo',
    deliveryPickupToast: 'Parcel picked up!',
    deliveryDoneToast: 'Delivered!',
    deliveryFailTimeout: "Time's up · Delivery failed",
    deliveryFailBusted: 'Delivery failed',
    minimapLabel: 'District map',
    metersUnit: 'm',
    secondsUnit: 's',
    saveWarning: 'Storage unavailable · Playing from memory',
    settingsBtn: 'Settings',
    settingsTitle: 'Settings',
    settingsBack: 'Back',
    soundToggleOn: 'Sound: On',
    soundToggleOff: 'Sound: Off',
    exportSave: 'Export save',
    importSave: 'Import save',
    resetProgress: 'Reset progress',
    resetConfirmPrompt: 'Reset saved progress?',
    resetConfirmYes: 'Yes, reset',
    resetConfirmNo: 'Cancel',
    exportDone: 'Save exported',
    importDone: 'Save imported',
    resetDone: 'Progress reset',
    importErrMalformed: 'Malformed JSON file',
    importErrVersion: 'Unsupported newer save version',
    importErrMoney: 'Invalid cash amount in save',
    importErrGeneric: 'Invalid save file',
  },
};

export function detectInitialLang() {
  try {
    const saved = localStorage.getItem('lukavala_lang');
    if (saved === 'hr' || saved === 'en') return saved;
  } catch {
    // Ignore storage errors in private/restricted mode.
  }
  return 'hr';
}

export function t(lang, key) {
  const table = DICTIONARY[lang] || DICTIONARY.hr;
  return table[key] ?? DICTIONARY.hr[key] ?? key;
}

export function formatWalletCents(cents, lang = 'hr') {
  const safe = Math.max(0, Math.round(Number.isFinite(cents) ? cents : 0));
  const euros = Math.floor(safe / 100);
  const rem = String(safe % 100).padStart(2, '0');
  return lang === 'en' ? `€${euros}.${rem}` : `${euros},${rem} €`;
}

