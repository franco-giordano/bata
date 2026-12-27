# bata

## Arduino drum pad

The [Arduino Uno R3 sketch](firmware/bata2-arduino/bata2-arduino.ino) from `bata2` reads a piezo sensor on pin `A0` and sends velocity-sensitive snare hits on MIDI channel 10 (note 38).

Open `firmware/bata2-arduino/bata2-arduino.ino` in the Arduino IDE and select **Arduino Uno** to build and upload it. For USB MIDI, the sketch expects the Uno R3’s ATmega16U2 to run dualMocoLUFA in standard-speed USB MIDI mode.
