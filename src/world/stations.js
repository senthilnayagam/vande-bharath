// The stations of the Chennai Central – KSR Bengaluru main line, in route order, as their platform boards
// show them: the state's own script and Hindi above, English below. The ride leaves Chennai, runs up the
// line to Bengaluru, then (the Vande Bharat runs either way) works back down it to Chennai, and so on.
//   script: 'ta' Tamil Nadu, 'te' Andhra Pradesh, 'kn' Karnataka
export const STATIONS = [
  { en: 'MGR Chennai Central', local: 'எம்.ஜி.ஆர். சென்னை சென்ட்ரல்', hi: 'एमजीआर चेन्नई सेंट्रल', script: 'ta' },
  { en: 'Perambur', local: 'பெரம்பூர்', hi: 'पेरम्बूर', script: 'ta' },
  { en: 'Avadi', local: 'ஆவடி', hi: 'आवडी', script: 'ta' },
  { en: 'Tiruvallur', local: 'திருவள்ளூர்', hi: 'तिरुवल्लूर', script: 'ta' },
  { en: 'Arakkonam Jn.', local: 'அரக்கோணம் சந்திப்பு', hi: 'अरक्कोणम जंक्शन', script: 'ta' },
  { en: 'Sholinghur', local: 'சோளிங்கர்', hi: 'शोलिंगुर', script: 'ta' },
  { en: 'Walajah Road Jn.', local: 'வாலாஜா ரோடு சந்திப்பு', hi: 'वालाजा रोड जंक्शन', script: 'ta' },
  { en: 'Katpadi Jn.', local: 'காட்பாடி சந்திப்பு', hi: 'काटपाडी जंक्शन', script: 'ta' },
  { en: 'Gudiyattam', local: 'குடியாத்தம்', hi: 'गुडियात्तम', script: 'ta' },
  { en: 'Ambur', local: 'ஆம்பூர்', hi: 'आम्बूर', script: 'ta' },
  { en: 'Vaniyambadi', local: 'வாணியம்பாடி', hi: 'वाणियम्बाडी', script: 'ta' },
  { en: 'Jolarpettai Jn.', local: 'ஜோலார்பேட்டை சந்திப்பு', hi: 'जोलारपेट्टै जंक्शन', script: 'ta' },
  { en: 'Kuppam', local: 'కుప్పం', hi: 'कुप्पम', script: 'te' },
  { en: 'Bangarapet Jn.', local: 'ಬಂಗಾರಪೇಟೆ ಜಂಕ್ಷನ್', hi: 'बंगारपेट जंक्शन', script: 'kn' },
  { en: 'Malur', local: 'ಮಾಲೂರು', hi: 'मालूर', script: 'kn' },
  { en: 'Whitefield', local: 'ವೈಟ್‌ಫೀಲ್ಡ್', hi: 'व्हाइटफील्ड', script: 'kn' },
  { en: 'Krishnarajapuram', local: 'ಕೃಷ್ಣರಾಜಪುರಂ', hi: 'कृष्णराजपुरम', script: 'kn' },
  { en: 'Bengaluru Cantt.', local: 'ಬೆಂಗಳೂರು ದಂಡು', hi: 'बेंगलूरु छावनी', script: 'kn' },
  { en: 'KSR Bengaluru', local: 'ಕೆ.ಎಸ್.ಆರ್. ಬೆಂಗಳೂರು', hi: 'केएसआर बेंगलूरु', script: 'kn' },
];

const BY_NAME = new Map(STATIONS.map((s) => [s.en, s]));
export const stationByName = (name) => BY_NAME.get(name) ?? null;

/** The n-th station the ride comes to: out from Chennai to Bengaluru, then back, for ever. */
export function stationAt(n) {
  const last = STATIONS.length - 1;
  const period = last * 2;
  const k = ((n + 1) % period + period) % period;     // the ride starts just out of Chennai Central
  return STATIONS[k <= last ? k : period - k];
}
