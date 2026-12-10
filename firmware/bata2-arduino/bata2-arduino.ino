const int PIEZO_PIN = A0;
const int LED_PIN = LED_BUILTIN;
const int THRESHOLD = 450;
const unsigned long COOLDOWN = 20;
const unsigned long PEAK_WINDOW = 10;
const unsigned long REARM_QUIET_US = 8000;
const unsigned long LED_DURATION = 50;
const unsigned long NOTE_DURATION = 10;

const byte SNARE_NOTE = 38;
const byte DRUM_NOTE_ON = 0x99;  // MIDI channel 10
const byte DRUM_NOTE_OFF = 0x89;

unsigned long lastHit = 0;
unsigned long quietSince = 0;
bool hasHit = false;
bool belowThreshold = false;
bool ledOn = false;
bool noteOn = false;

void sendNote(byte status, byte velocity) {
  const byte message[] = {status, SNARE_NOTE, velocity};
  Serial.write(message, sizeof(message));
}

void setup() {
  // The Uno R3's ATmega16U2 runs dualMocoLUFA in standard-speed USB MIDI mode.
  Serial.begin(31250);
  pinMode(PIEZO_PIN, INPUT);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
}

void loop() {
  const unsigned long now = millis();

  if (noteOn && now - lastHit >= NOTE_DURATION) {
    sendNote(DRUM_NOTE_OFF, 0);
    noteOn = false;
  }
  if (ledOn && now - lastHit >= LED_DURATION) {
    digitalWrite(LED_PIN, LOW);
    ledOn = false;
  }

  int peak = analogRead(PIEZO_PIN);
  const unsigned long sampleTime = micros();
  if (peak <= THRESHOLD) {
    if (!belowThreshold) {
      quietSince = sampleTime;
      belowThreshold = true;
    }
    return;
  }

  // Ringing restarts the quiet interval, including during the cooldown.
  const bool rearmed = belowThreshold && sampleTime - quietSince >= REARM_QUIET_US;
  belowThreshold = false;
  if (hasHit && (!rearmed || now - lastHit < COOLDOWN)) {
    return;
  }

  const unsigned long start = millis();
  while (millis() - start < PEAK_WINDOW) {
    const int reading = analogRead(PIEZO_PIN);
    if (reading > peak) {
      peak = reading;
    }
  }

  lastHit = millis();
  hasHit = true;
  digitalWrite(LED_PIN, HIGH);
  ledOn = true;

  // Match BATA's conversion from a 10-bit peak to MIDI velocity 1–127.
  const byte velocity = 1 + (peak * 126UL + 511) / 1023;
  sendNote(DRUM_NOTE_ON, velocity);
  noteOn = true;
}
