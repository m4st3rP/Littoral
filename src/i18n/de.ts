import {TranslationCatalog} from './types';

export const DE_TRANSLATIONS: TranslationCatalog = {
  meta: {
    documentTitle: 'Littoral — Küsten-Klanglandschaft',
    mediaArtist: 'Littoral Küsten-Klanglandschaft',
    languageName: 'Deutsch',
    switchLanguageAria: 'Sprache auf Englisch umstellen',
  },
  nav: {
    primaryAria: 'Hauptbereiche',
    mobileAria: 'Mobile Navigation',
    studioToolsAria: 'Studio-Werkzeuge',
    soundDeck: 'Klangpult',
    mixer: 'Mixer',
    presets: 'Szenen',
    sleepAndDisplay: 'Timer & Ansicht',
    timer: 'Timer',
    androidApk: 'Android APK',
    android: 'Android',
    listen: 'Anhören',
    pause: 'Pause',
    playSoundscapeAria: 'Küstenklänge abspielen',
    pauseSoundscapeAria: 'Küstenklänge pausieren',
  },
  weather: {
    bands: {
      Calm: 'Ruhig',
      Moderate: 'Mäßig',
      Stormy: 'Stürmisch',
    },
    coastLabels: {
      Calm: 'Ruhige Küste',
      Moderate: 'Bewegte Küste',
      Stormy: 'Stürmische Küste',
    },
  },
  horizon: {
    canvasAria: 'Adaptiver Küstenhimmel und Meereshorizont',
    customShoreline: 'Eigene Küste',
    modeNight: 'Nacht',
    modeAdaptive: 'Adaptiv',
    drifting: 'Driftend',
    sleepTimerLabel: 'Schlaftimer',
    paused: 'Pausiert',
    fadingOut: 'Blendet aus',
    nightMode: 'Nachtmodus',
    adaptiveSky: 'Adaptiver Himmel',
    weatherDrift: 'Wetterdrift',
    coastIntensityLabel: 'Küstenintensität (Alle aktiven Ebenen)',
    calmShore: 'Ruhiges Ufer',
    overcastSurf: 'Bedeckte Brandung',
    heavyStorm: 'Schwerer Sturm',
    masterOutput: 'Gesamtlautstärke',
  },
  deck: {
    title: 'Küsten-Klangebenen',
    activeSummary: (active, total) =>
      `${active} von ${total} aktiv · Prozedurale Synthese ohne Schleifen`,
    reset: 'Zurücksetzen',
    resetToPresetTitle: (presetName) => `Auf „${presetName}“ zurücksetzen`,
    batchControlsAria: 'Steuerung für alle Ebenen',
    layersLabel: 'Ebenen',
    allOff: 'Alle aus',
    allOn: 'Alle an',
    levelsLabel: 'Pegel',
    intensityLabel: 'Intensität',
    min: 'Min',
    med: 'Mittel',
    max: 'Max',
    allLevelsMediumAria: 'Alle Ebenenpegel auf Mittel (50 %) setzen',
    allIntensitiesMediumAria: 'Alle Ebenenintensitäten auf Mittel (50 %) setzen',
  },
  layerRow: {
    muted: 'Stumm',
    test: 'Test',
    level: 'Pegel',
    intensity: 'Intensität',
    min: 'Min',
    max: 'Max',
    calm: 'Ruhig',
    moderate: 'Mäßig',
    stormy: 'Stürmisch',
    toggleAria: (layerName, enabled) => `${layerName} ${enabled ? 'ein' : 'aus'}`,
    soundOptionsAria: (layerName) => `${layerName} Klangvarianten`,
    minimiseLevelAria: (layerName) => `Pegel für ${layerName} minimieren`,
    midLevelAria: (layerName) => `Pegel für ${layerName} auf 50 % setzen`,
    maximiseLevelAria: (layerName) => `Pegel für ${layerName} maximieren`,
    minimiseIntensityAria: (layerName) => `Intensität für ${layerName} minimieren`,
    midIntensityAria: (layerName) => `Intensität für ${layerName} auf 50 % setzen`,
    maximiseIntensityAria: (layerName) => `Intensität für ${layerName} maximieren`,
  },
  presetsPanel: {
    saveCurrentMix: 'Aktuellen Mix speichern',
    placeholder: 'z. B. Regen an der Steilküste',
    save: 'Speichern',
    emptyNameError: 'Gib einen kurzen Titel für deinen Küstenmix ein.',
    yourSavedMixes: 'Deine gespeicherten Mixe',
    activeLayersCount: (count) => `${count} aktive ${count === 1 ? 'Ebene' : 'Ebenen'}`,
    deletePresetAria: (name) => `„${name}“ löschen`,
    curatedCoastalScenes: 'Kuratierte Küstenszenen',
    customMixDescription: (bandKey) => {
      const label =
        bandKey === 'Calm' ? 'ruhig' : bandKey === 'Moderate' ? 'mäßig' : 'stürmisch';
      return `Eigener Küstenmix (${label}).`;
    },
  },
  sleepPanel: {
    sleepTimer: 'Schlaftimer',
    statusFadingOut: 'Blendet aus',
    statusActive: 'Aktiv',
    statusIdle: '60 s sanftes Ausblenden',
    loweringSoftly: 'Klänge werden sanft ausgeblendet',
    remainingUntilPause: 'Verbleibend bis zur Pause',
    extendTenMin: '+10 Min.',
    cancelTimer: 'Timer abbrechen',
    minutesShort: (mins) => `${mins}m`,
    customMinutes: 'Eigene Minuten',
    startMinutes: (mins) => `${mins} Min. starten`,
    weatherDrift: 'Wetterdrift',
    weatherDriftDesc:
      'Variiert Dünung, Windböen und Regenintensität sanft über Minuten hinweg, damit die Küste lebendig bleibt.',
    toggleDriftAria: 'Wetterdrift umschalten',
    driftSpeedAria: 'Geschwindigkeit der Wetterdrift',
    driftSpeeds: {
      gentle: 'Sanft',
      natural: 'Natürlich',
      dramatic: 'Dynamisch',
    },
    visualsAndDisplay: 'Darstellung & Sprache',
    nightModeVisuals: 'Nachtmodus-Ansicht',
    nightModeDesc:
      'Tiefschwarzer OLED-Himmel mit mondbeschienenen Wellen und Regen, ruhigen Sternen und gedämpften Blitzen.',
    toggleNightModeAria: 'Nachtmodus umschalten',
    keepScreenAwake: 'Bildschirm aktiv halten',
    wakeLockActive: 'Bildschirm bleibt während der Wiedergabe aktiv.',
    wakeLockSupported: 'Verhindert das Ausschalten des Bildschirms am Bett.',
    wakeLockNativeAndroid: 'Wird auf diesem Gerät automatisch über die Android-Mediensitzung verwaltet.',
    wakeLockUnsupported: 'Das Wachhalten des Bildschirms wird von diesem Browser nicht unterstützt.',
    toggleWakeLockAria: 'Bildschirm-Wachhalten umschalten',
    language: 'Sprache',
    languageDesc: 'Wähle die Anzeigesprache für Littoral.',
    languageGroupAria: 'Anzeigesprache',
  },
  androidPanel: {
    title: 'Android-APK & PWA-Paketierung',
    subtitle:
      'Littoral läuft zu 100 % offline ohne externe Audiodateien – bereit für die direkte PWA-Installation, TWA-Play-Store-Builds oder eigenständige Capacitor-APKs.',
    webAppManifest: 'Web-App-Manifest',
    manifestReady: 'Eigenständig · Bereit',
    adaptiveIcons: 'Adaptive & maskierbare Icons',
    offlineServiceWorker: 'Offline-Service-Worker',
    swActive: 'Aktiv',
    swConfigured: 'Konfiguriert',
    twaAndCapacitorConfigs: 'TWA- & Capacitor-Konfiguration',
    included: 'Enthalten',
    tabTwa: 'TWA (Bubblewrap / PWABuilder)',
    tabCapacitor: 'Capacitor (Offline-APK)',
    twaIntroBeforeFile:
      'Trusted Web Activity verpackt die bereitgestellte HTTPS-URL in eine schlanke Android-APK (<2 MB) mit voller Chrome-Web-Audio- und 120-Hz-Leistung. Ersetze nach dem Signieren den SHA-256-Fingerabdruck in ',
    twaIntroAfterFile: ', um die Browser-Adressleiste auszublenden.',
    copyTwaAria: 'Bubblewrap-Befehle kopieren',
    twaNoCliBeforeSite: 'Lieber ohne Kommandozeile bauen? Füge deine URL direkt bei ',
    twaNoCliAfterSite: ' ein, um automatisch eine signierte Android-APK und ein AAB-Paket zu erstellen.',
    capacitorIntroPart1: 'Capacitor bündelt die kompilierten ',
    capacitorIntroPart2:
      '-Web-Assets in einer eigenständigen Android-APK, die selbst beim ersten Start keinen Internetzugang benötigt. ',
    capacitorIntroPart3: ' ist bereits mit der Paket-ID ',
    copyCapacitorAria: 'Capacitor-Build-Befehle kopieren',
    outputApkLocation: 'Speicherort der APK-Datei:',
  },
  pwa: {
    installApp: 'App installieren',
    installShort: 'Installieren',
    installOnIos: 'Auf iOS installieren',
    iosModalTitle: 'Auf iPhone oder iPad installieren',
    closeInstructionsAria: 'Installationshinweise schließen',
    iosStep1Before: '1. Tippe in der Safari-Symbolleiste auf ',
    iosStep1Highlight: 'Teilen',
    iosStep1After: '.',
    iosStep2Before: '2. Scrolle nach unten und wähle ',
    iosStep2Highlight: 'Zum Home-Bildschirm',
    iosStep2After: '.',
    iosStep3: '3. Starte Littoral vom Home-Bildschirm für Vollbild-Wiedergabe offline.',
    done: 'Fertig',
  },
  offline: {
    banner: 'Offline-Modus · Lokale Audio-Engine aktiv',
  },
  errorBoundary: {
    title: 'Littoral ist in raue See geraten',
    description:
      'Ein unerwarteter Fehler hat die Audio-Oberfläche unterbrochen. Lade die Seite neu, um deinen gespeicherten Küstenmix wiederherzustellen.',
    reloadButton: 'Studio neu laden',
  },
  toasts: {
    audioStartFailed:
      'Audiowiedergabe konnte nicht gestartet werden – bitte erneut auf Anhören tippen',
    allLayersEnabled: 'Alle Ebenen aktiviert',
    allLayersDisabled: 'Alle Ebenen deaktiviert',
    allLevelsMinimised: 'Alle Ebenenpegel minimiert (0 %)',
    allLevelsMedium: 'Alle Ebenenpegel auf Mittel gesetzt (50 %)',
    allLevelsMaximised: 'Alle Ebenenpegel maximiert (100 %)',
    allIntensitiesMinimised: 'Alle Ebenenintensitäten minimiert (0 %)',
    allIntensitiesMedium: 'Alle Ebenenintensitäten auf Mittel gesetzt (50 %)',
    allIntensitiesMaximised: 'Alle Ebenenintensitäten maximiert (100 %)',
    loadedPreset: (name) => `„${name}“ geladen`,
    savedPreset: (name) => `„${name}“ gespeichert`,
    deletedCustomMix: 'Eigenen Mix gelöscht',
    nightModeEnabled: 'Nachtmodus aktiviert',
    adaptiveSkyEnabled: 'Adaptiver Himmel aktiviert',
    weatherDriftEnabled: 'Wetterdrift aktiviert',
    weatherDriftPaused: 'Wetterdrift pausiert',
    sleepTimerFinished: 'Schlaftimer abgelaufen – Wiedergabe pausiert',
    sleepTimerSet: (mins) => `Schlaftimer auf ${mins} Min. gestellt`,
    sleepTimerExtended: (mins) => `Timer um ${mins} Min. verlängert`,
    sleepTimerCancelled: 'Schlaftimer abgebrochen',
    languageSwitched: 'Sprache auf Deutsch umgestellt',
  },
  layers: {
    waves: {
      name: 'Meereswellen',
      subtitle:
        'Physikalisch modellierte Brandung, Hafenplätschern, Klippenwogen, ferne Dünung und Kielwasser',
      calmLabel: 'Sanfte Bucht',
      moderateLabel: 'Rollende Brandung',
      stormyLabel: 'Atlantikbrecher',
      variants: {
        a: {
          label: 'Sturzbrandung',
          character:
            '6-schichtige Sturzbrandung mit Druckwelle, Hinze-Brandungswand, samtigem Schaum & Blasen',
        },
        b: {
          label: 'Sandstrand',
          character:
            'Sanft auslaufende Strandwellen mit weichem, zeitversetztem Schaumrücklauf',
        },
        c: {
          label: 'Hafenplätschern',
          character:
            'Geschütztes Hafen- und Buchtwasser an Holzpfählen mit lebhaften Minnaert-Blasen, ohne Tosen',
        },
        d: {
          label: 'Felsbrandung',
          character:
            'Wuchtige Klippenbrandung, dumpfer Felsrückprall und aufsteigende Gischtfontänen',
        },
        e: {
          label: 'Ferne Dünung',
          character:
            'Weit entferntes Meeresrauschen vom Horizont – langsam, warm, ohne Brecher oder scharfes Zischen',
        },
        f: {
          label: 'Offene See',
          character:
            'Bugwelle und Kielwasser auf hoher See, tiefe Dünung und leichtes Plätschern an der Wasserlinie',
        },
      },
    },
    rain: {
      name: 'Küstenregen',
      subtitle: 'Luftgedämpfter Regenschleier, feines Prasseln und realistische Oberflächen-Tropfen',
      calmLabel: 'Seenebel',
      moderateLabel: 'Stetiger Schauer',
      stormyLabel: 'Sturmböenregen',
      variants: {
        a: {
          label: 'Offener Schauer',
          character: 'Luftgedämpfter Küstenregen-Schleier und feines, perlendes Regenprasseln',
        },
        b: {
          label: 'Laubdach',
          character: 'Klares Regenprasseln auf dichtem Laub mit schwereren, herabfallenden Tropfen',
        },
        c: {
          label: 'Holzdeck',
          character: 'Resonierende Holzplanken unter einem warm gedämpften Küstenschauer',
        },
      },
    },
    puddles: {
      name: 'Regenpfützen',
      subtitle: 'Tropfen auf stehendem Wasser, feine Oberflächenklicks und aufsteigende Minnaert-Blasen',
      calmLabel: 'Vereinzelte Tropfen',
      moderateLabel: 'Lebhafte Pfützen',
      stormyLabel: 'Überflutete Lachen',
      variants: {
        a: {
          label: 'Gezeitentümpel',
          character:
            'Stehende Regentropfen mit klaren Oberflächen-Plinks und aufsteigenden Minnaert-Blasen',
        },
        b: {
          label: 'Tiefe Pfützen',
          character: 'Tiefere, hohle Wasser-Plops und größere Luftblasen in tiefen Regenlachen',
        },
        c: {
          label: 'Dachtraufe',
          character:
            'Schwere, deutliche Abtropf-Tropfen, die gleichmäßig in eine flache Uferlache platschen',
        },
      },
    },
    wind: {
      name: 'Küstenwind',
      subtitle: 'Ziehende Böen, äolisches Wantenpfeifen, Hohlraumheulen und Küstenbewuchs',
      calmLabel: 'Leichte Brise',
      moderateLabel: 'Frische Böen',
      stormyLabel: 'Klippensturm',
      variants: {
        a: {
          label: 'Offene Brise',
          character: 'Ziehende Böen, äolisches Pfeifen in Wanten und sanftes Hintergrundrauschen',
        },
        b: {
          label: 'Dünengras',
          character: 'Strömungsrauschen im Strandhafer und feines Rascheln von Küstenbüschen',
        },
        c: {
          label: 'Kliffzug',
          character:
            'Tiefer Klippenwind, geschwindigkeitsabhängiges Hohlraumheulen und dezentes Böendröhnen',
        },
      },
    },
    thunder: {
      name: 'Ferner Donner',
      subtitle: '3D-Blitzkanäle, vierstufiges Donnergrollen und tiefer 30-Hz-Nachhall',
      calmLabel: 'Fernes Grollen',
      moderateLabel: 'Ziehende Zelle',
      stormyLabel: 'Nahes Gewitter',
      variants: {
        a: {
          label: 'Gewitterzelle',
          character: '4-stufiger 3D-Blitzkanal, wogender Nachhall und tiefes 30-Hz-Grollen',
        },
        b: {
          label: 'Naher Einschlag',
          character:
            'Elektrisches Knistern vor dem Knall, scharfe Mehrfachentladung und Himmelsriss',
        },
        c: {
          label: 'Inversionsgrollen',
          character: 'Weit getragenes Horizontgrollen durch maritime Temperaturinversion',
        },
      },
    },
    birds: {
      name: 'Möwen & Seevögel',
      subtitle: 'Syrinx-Möwenrufe, Doppler-Vorbeiflüge, Strandläufer und Schwarmchoreografie',
      calmLabel: 'Ruhige Rufe',
      moderateLabel: 'Offener Schwarm',
      stormyLabel: 'Im Sturmwind',
      variants: {
        a: {
          label: 'Silbermöwen',
          character:
            'Klare Syrinx-Rufe, Langrufe, Doppler-Vorbeiflüge und Antworten aus dem Schwarm',
        },
        b: {
          label: 'Schwarm & Alarm',
          character: 'Lebhafte Stakkato-Warnrufe und temperamentvolle Antworten mehrerer Möwen',
        },
        c: {
          label: 'Ferne Küste',
          character:
            'Weite Möwenrufe über offenem Wasser kombiniert mit klaren Strandläufer-Pfiffen',
        },
      },
    },
    gravel: {
      name: 'Uferkiesel',
      subtitle: 'Wellensynchrones Kiesrollen, feines Rieseln und dumpf klopfende Ufersteine',
      calmLabel: 'Feiner Kies',
      moderateLabel: 'Rollende Kiesel',
      stormyLabel: 'Grobes Geröll',
      variants: {
        a: {
          label: 'Kiesrücklauf',
          character: 'Wellensynchrones Kiesrollen und feines Rieseln im ablaufenden Sog',
        },
        b: {
          label: 'Kieselstrand',
          character: 'Abgerundete Küstenkiesel, die im Sog aneinanderklacken und rollen',
        },
        c: {
          label: 'Buchtgeröll',
          character:
            'Schwerere Steine, die in der zurückziehenden Brandung dumpf rollen und klopfen',
        },
      },
    },
    foghorn: {
      name: 'Nebelhorn',
      subtitle: 'Pneumatische Leuchtturm-Diaphone, COLREG-Schiffshörner und Dampfpfeifen',
      calmLabel: 'Fernes Horn',
      moderateLabel: 'Hafennebel',
      stormyLabel: 'Sturmwarnung',
      variants: {
        a: {
          label: 'Typ F2T',
          character: 'Zweitöniges Leuchtturm-Diaphon mit charakteristischem Luftventil-Abfall',
        },
        b: {
          label: 'Supertyfon',
          character: 'Zweistimmiges COLREG-Schiffshorn mit Schwebung im Hafennebel',
        },
        c: {
          label: 'Dampfpfeife',
          character: 'Dreiklang-Dampfpfeife und 5 km weit durch Nebel gedämpftes Fahrwasserhorn',
        },
      },
    },
    bells: {
      name: 'Hafenglocken',
      subtitle: 'Von Wellen geschaukelte Gussbronze-Glockenbojen, Gongbojen und Fahrwasserglocken',
      calmLabel: 'Vereinzelte Boje',
      moderateLabel: 'Wogendes Geläut',
      stormyLabel: 'Sturmgeläut',
      variants: {
        a: {
          label: 'Bronzeboje',
          character: 'Von der Dünung geschaukelte Hafenglockenboje aus Gussbronze',
        },
        b: {
          label: 'Gongboje',
          character: 'Schwere maritime Gongboje mit langsam wogender Bronzeresonanz',
        },
        c: {
          label: 'Fahrwasserglocke',
          character: 'Höher gestimmte, ferne Fahrwasser-Glockenboje im Hafennebel',
        },
      },
    },
  },
  builtInPresets: {
    'dune-morning': {
      name: 'Morgen im Dünengras',
      description:
        'Sonniger Sandstrand mit sanfter Brandung, wehendem Strandhafer und fernen Seevögeln.',
    },
    'midnight-sleep': {
      name: 'Mitternachtsflut zum Einschlafen',
      description:
        'Fernes Meeresatmen, warm gedämpfter Regen auf dem Deck, hohle Pfützen und sanfte Horizontwärme.',
    },
    'boathouse-deck': {
      name: 'Bootshaus-Regendeck',
      description:
        'Geschütztes Wasser an Stegpfählen unter Regen auf Holz, Dachtraufen und einer einsamen Fahrwasserglocke.',
    },
    'shingle-drizzle': {
      name: 'Nieselregen in der Kiesbucht',
      description:
        'Nasse Küstenkiesel im Brandungssog unter offenem Regenschauer und Gezeitentümpeln.',
    },
    'harbor-fog': {
      name: 'Hafennebel in der Dämmerung',
      description:
        'Ruhiges Hafenwasser an der Kaimauer im kühlen Nebel mit Diaphon-Nebelhorn und Bronzeboje.',
    },
    'gull-pier': {
      name: 'Sonnige Möwenmole',
      description:
        'Helle Seebrücke mit lebhaften Möwenrufen, Brise in den Wanten und schaukelnder Bronzeboje.',
    },
    'offshore-watch': {
      name: 'Nachtwache auf See',
      description:
        'Unterwegs auf hoher See – stetiges Kielwasser, Wind in den Wanten, Deckregen und fernes Schiffshorn.',
    },
    'cliffside-gale': {
      name: 'Sturm an der Steilküste',
      description:
        'Ausgesetzte Felsküste mit wuchtiger Brandung, Gischt, heulenden Böen, Geröll und Gongboje.',
    },
    'atlantic-squall': {
      name: 'Nordatlantik-Gewitterbö',
      description:
        'Heftiges Küstengewitter mit prasselndem Platzregen, nahen Blitzen, Sturmböen und hohen Brechern.',
    },
  },
};
