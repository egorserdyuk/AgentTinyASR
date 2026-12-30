// Generated from the actual TinyASR model file headers (38 packs, revision
// 0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239). Regenerate with
// `node scripts/generate-languages.mjs` after updating the model collection.

export interface LanguagePack {
  name: string;
  languages: string[];
}

export const PACKS: LanguagePack[] = [
  {
    "name": "am",
    "languages": [
      "am"
    ]
  },
  {
    "name": "ar",
    "languages": [
      "ar",
      "ar-EG",
      "ar-Levantine",
      "ar-Gulf",
      "ar-IQ",
      "ar-MA",
      "ar-DZ",
      "ar-TN",
      "ar-LY",
      "ar-SD",
      "ar-YE",
      "ar-MR"
    ]
  },
  {
    "name": "be",
    "languages": [
      "be"
    ]
  },
  {
    "name": "bg-sr-hr-bs-sl-mk",
    "languages": [
      "bg",
      "sr",
      "sr_latn",
      "hr",
      "bs",
      "sl",
      "mk"
    ]
  },
  {
    "name": "bn",
    "languages": [
      "bn"
    ]
  },
  {
    "name": "el",
    "languages": [
      "el"
    ]
  },
  {
    "name": "en-es-it-pt",
    "languages": [
      "en",
      "es",
      "it",
      "pt"
    ]
  },
  {
    "name": "en-fa",
    "languages": [
      "en",
      "fa"
    ]
  },
  {
    "name": "en-km",
    "languages": [
      "en",
      "km"
    ]
  },
  {
    "name": "en-ru-uk",
    "languages": [
      "en",
      "ru",
      "uk"
    ]
  },
  {
    "name": "fa",
    "languages": [
      "fa"
    ]
  },
  {
    "name": "fr-de",
    "languages": [
      "fr",
      "de"
    ]
  },
  {
    "name": "gu-bn-pa-si-or-as",
    "languages": [
      "gu",
      "bn",
      "pa",
      "si",
      "or",
      "as"
    ]
  },
  {
    "name": "he",
    "languages": [
      "he"
    ]
  },
  {
    "name": "hi-mr-ur",
    "languages": [
      "hi",
      "hi-Deva",
      "mr",
      "mr-Deva",
      "ur"
    ]
  },
  {
    "name": "hu-fi-et",
    "languages": [
      "hu",
      "fi",
      "et"
    ]
  },
  {
    "name": "id-ms",
    "languages": [
      "id",
      "ms"
    ]
  },
  {
    "name": "ja",
    "languages": [
      "ja",
      "ja-Hira",
      "ja-Kana"
    ]
  },
  {
    "name": "ka-hy",
    "languages": [
      "ka",
      "hy"
    ]
  },
  {
    "name": "kk-ky",
    "languages": [
      "kk",
      "ky"
    ]
  },
  {
    "name": "ko",
    "languages": [
      "ko"
    ]
  },
  {
    "name": "ku",
    "languages": [
      "ku-Kurmanji",
      "ku-Sorani"
    ]
  },
  {
    "name": "lt-lv",
    "languages": [
      "lt",
      "lv"
    ]
  },
  {
    "name": "mn",
    "languages": [
      "mn"
    ]
  },
  {
    "name": "my",
    "languages": [
      "my"
    ]
  },
  {
    "name": "nl-sv-no-da-is-af",
    "languages": [
      "nl",
      "sv",
      "no-Bokmål",
      "no-Nynorsk",
      "da",
      "is",
      "af"
    ]
  },
  {
    "name": "pl-cs-sk",
    "languages": [
      "pl",
      "cs",
      "sk"
    ]
  },
  {
    "name": "ro-sq",
    "languages": [
      "ro",
      "sq"
    ]
  },
  {
    "name": "ta-te-kn-ml",
    "languages": [
      "ta",
      "te",
      "kn",
      "ml"
    ]
  },
  {
    "name": "tg",
    "languages": [
      "tg"
    ]
  },
  {
    "name": "th-lo",
    "languages": [
      "th",
      "lo"
    ]
  },
  {
    "name": "tk",
    "languages": [
      "tk"
    ]
  },
  {
    "name": "tr-az",
    "languages": [
      "tr",
      "az"
    ]
  },
  {
    "name": "tt-ba",
    "languages": [
      "tt",
      "ba"
    ]
  },
  {
    "name": "uz",
    "languages": [
      "en",
      "uz-Latn",
      "uz-Latin-Russian",
      "uz-Cyrl"
    ]
  },
  {
    "name": "vi",
    "languages": [
      "vi"
    ]
  },
  {
    "name": "yue",
    "languages": [
      "yue"
    ]
  },
  {
    "name": "zh",
    "languages": [
      "zh-Hans",
      "zh-Hant"
    ]
  }
];

export const LANGUAGE_CODES: string[] = ["am","ar","ar-EG","ar-Levantine","ar-Gulf","ar-IQ","ar-MA","ar-DZ","ar-TN","ar-LY","ar-SD","ar-YE","ar-MR","be","bg","sr","sr_latn","hr","bs","sl","mk","bn","el","en","es","it","pt","fa","km","ru","uk","fr","de","gu","pa","si","or","as","he","hi","hi-Deva","mr","mr-Deva","ur","hu","fi","et","id","ms","ja","ja-Hira","ja-Kana","ka","hy","kk","ky","ko","ku-Kurmanji","ku-Sorani","lt","lv","mn","my","nl","sv","no-Bokmål","no-Nynorsk","da","is","af","pl","cs","sk","ro","sq","ta","te","kn","ml","tg","th","lo","tk","tr","az","tt","ba","uz-Latn","uz-Latin-Russian","uz-Cyrl","vi","yue","zh-Hans","zh-Hant"];

export const LANGUAGE_OPTIONS: string[] = ["auto", ...LANGUAGE_CODES];

const labels: Record<string, string> = {
  "am": "Amharic (am)",
  "ar": "Arabic (ar)",
  "ar-EG": "Arabic (Egypt) (ar-EG)",
  "ar-Levantine": "ar-Levantine (ar-Levantine)",
  "ar-Gulf": "Arabic (Gulf) (ar-Gulf)",
  "ar-IQ": "Arabic (Iraq) (ar-IQ)",
  "ar-MA": "Arabic (Morocco) (ar-MA)",
  "ar-DZ": "Arabic (Algeria) (ar-DZ)",
  "ar-TN": "Arabic (Tunisia) (ar-TN)",
  "ar-LY": "Arabic (Libya) (ar-LY)",
  "ar-SD": "Arabic (Sudan) (ar-SD)",
  "ar-YE": "Arabic (Yemen) (ar-YE)",
  "ar-MR": "Arabic (Mauritania) (ar-MR)",
  "be": "Belarusian (be)",
  "bg": "Bulgarian (bg)",
  "sr": "Serbian (sr)",
  "sr_latn": "Serbian (Latin) (sr_latn)",
  "hr": "Croatian (hr)",
  "bs": "Bosnian (bs)",
  "sl": "Slovenian (sl)",
  "mk": "Macedonian (mk)",
  "bn": "Bangla (bn)",
  "el": "Greek (el)",
  "en": "English (en)",
  "es": "Spanish (es)",
  "it": "Italian (it)",
  "pt": "Portuguese (pt)",
  "fa": "Persian (fa)",
  "km": "Khmer (km)",
  "ru": "Russian (ru)",
  "uk": "Ukrainian (uk)",
  "fr": "French (fr)",
  "de": "German (de)",
  "gu": "Gujarati (gu)",
  "pa": "Punjabi (pa)",
  "si": "Sinhala (si)",
  "or": "Odia (or)",
  "as": "Assamese (as)",
  "he": "Hebrew (he)",
  "hi": "Hindi (hi)",
  "hi-Deva": "Hindi (Devanagari) (hi-Deva)",
  "mr": "Marathi (mr)",
  "mr-Deva": "Marathi (Devanagari) (mr-Deva)",
  "ur": "Urdu (ur)",
  "hu": "Hungarian (hu)",
  "fi": "Finnish (fi)",
  "et": "Estonian (et)",
  "id": "Indonesian (id)",
  "ms": "Malay (ms)",
  "ja": "Japanese (ja)",
  "ja-Hira": "Japanese (Hiragana) (ja-Hira)",
  "ja-Kana": "Japanese (Katakana) (ja-Kana)",
  "ka": "Georgian (ka)",
  "hy": "Armenian (hy)",
  "kk": "Kazakh (kk)",
  "ky": "Kyrgyz (ky)",
  "ko": "Korean (ko)",
  "ku-Kurmanji": "Kurdish (KURMANJI) (ku-Kurmanji)",
  "ku-Sorani": "Kurdish (SORANI) (ku-Sorani)",
  "lt": "Lithuanian (lt)",
  "lv": "Latvian (lv)",
  "mn": "Mongolian (mn)",
  "my": "Burmese (my)",
  "nl": "Dutch (nl)",
  "sv": "Swedish (sv)",
  "no-Bokmål": "Norwegian (Bokmål) (no-Bokmål)",
  "no-Nynorsk": "Norwegian (Nynorsk) (no-Nynorsk)",
  "da": "Danish (da)",
  "is": "Icelandic (is)",
  "af": "Afrikaans (af)",
  "pl": "Polish (pl)",
  "cs": "Czech (cs)",
  "sk": "Slovak (sk)",
  "ro": "Romanian (ro)",
  "sq": "Albanian (sq)",
  "ta": "Tamil (ta)",
  "te": "Telugu (te)",
  "kn": "Kannada (kn)",
  "ml": "Malayalam (ml)",
  "tg": "Tajik (tg)",
  "th": "Thai (th)",
  "lo": "Lao (lo)",
  "tk": "Turkmen (tk)",
  "tr": "Turkish (tr)",
  "az": "Azerbaijani (az)",
  "tt": "Tatar (tt)",
  "ba": "Bashkir (ba)",
  "uz-Latn": "Uzbek (Latin) (uz-Latn)",
  "uz-Latin-Russian": "Uzbek (Mixed script) (uz-Latin-Russian)",
  "uz-Cyrl": "Uzbek (Cyrillic) (uz-Cyrl)",
  "vi": "Vietnamese (vi)",
  "yue": "Cantonese (yue)",
  "zh-Hans": "Simplified Chinese (zh-Hans)",
  "zh-Hant": "Traditional Chinese (zh-Hant)"
};

export const LANGUAGE_LABELS: Record<string, string> = {
  auto: "Auto-detect (tinylid)",
  ...labels,
};
