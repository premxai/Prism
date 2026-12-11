/** Text-to-speech for the lesson's spoken lines, with a graceful no-op where it is missing. */

let voices: SpeechSynthesisVoice[] = []

function loadVoices(): void {
  if (typeof speechSynthesis === 'undefined') return
  voices = speechSynthesis.getVoices()
}

if (typeof speechSynthesis !== 'undefined') {
  loadVoices()
  speechSynthesis.addEventListener?.('voiceschanged', loadVoices)
}

export function canSpeak(): boolean {
  return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'
}

function pickVoice(): SpeechSynthesisVoice | undefined {
  if (voices.length === 0) loadVoices()
  const english = voices.filter((v) => v.lang.startsWith('en'))
  return (
    english.find((v) => /samantha|jenny|aria|google us english|natural/i.test(v.name)) ??
    english.find((v) => v.default) ??
    english[0]
  )
}

export function speak(text: string): void {
  if (!canSpeak() || !text.trim()) return
  speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.rate = 1.02
  utterance.pitch = 1
  const voice = pickVoice()
  if (voice) utterance.voice = voice
  speechSynthesis.speak(utterance)
}

export function stopSpeaking(): void {
  if (canSpeak()) speechSynthesis.cancel()
}
