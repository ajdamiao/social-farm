# Leitor de tela do Android

`screen-reader.jar` é o `ScreenReader.java` desta pasta compilado. A ponte copia o arquivo para `/data/local/tmp` e o executa pelo `adb`. Ele não instala nenhum app, não precisa de root e só lê a tela.

O `uiautomator dump`, que já vem no Android, exige 1 segundo sem mudanças na tela. Em vídeos com barra de progresso isso não acontece, e a leitura falha depois de 10 segundos.

Para compilar de novo, use o JDK 17 ou mais novo e o Android SDK com `platforms;android-33` e um `build-tools`:

```bash
cd scripts/android-reader
javac --release 8 -encoding UTF-8 -cp "$ANDROID_HOME/platforms/android-33/android.jar" -d /tmp/leitor ScreenReader.java
d8 --release --min-api 26 --lib "$ANDROID_HOME/platforms/android-33/android.jar" --output screen-reader.jar /tmp/leitor/ScreenReader.class
```
