# Development Build (Dev Client) — Android (pentru notificări)

## De ce ai nevoie
- `expo-notifications` NU funcționează complet în **Expo Go** (Android) în SDK 53+.
- Pentru notificări (și alte module native) ai nevoie de **Development Build** (dev-client).

## Pași (o singură dată)
1. Instalează EAS CLI:

```bash
npm i -g eas-cli
```

2. Log in (se deschide browser / îți cere cont Expo):

```bash
eas login
```

3. Inițializează EAS în proiect (din `diabet-mobile-app/`):

```bash
cd /home/cristi/Documents/projects/Diabet-app-web-mobile/diabet-mobile-app
eas init
```

## Build Dev Client (APK) + instalare pe telefon
1. Rulează build-ul de development:

```bash
cd /home/cristi/Documents/projects/Diabet-app-web-mobile/diabet-mobile-app
eas build --profile development --platform android
```

2. După ce build-ul e gata, EAS îți dă un link. Deschizi link-ul pe Android și instalezi APK-ul.

## Pornești serverul de dev și te conectezi
1. Pornești Metro în modul dev-client:

```bash
cd /home/cristi/Documents/projects/Diabet-app-web-mobile/diabet-mobile-app
npm run start:dev
```

2. Deschizi aplicația instalată (Dev Build) și scanezi QR-ul / alegi proiectul.

## Notă
- Pentru notificări “push” reale (remote), ai nevoie de configurație suplimentară (FCM/APNs). În app noi folosim în primul rând **local notifications**.

## Debug notificări Simplera (Android)
- Listener-ul Android pentru notificări externe este adăugat prin pluginul Expo `./plugins/with-simplera-notification-listener`.
- Filtrare implicită: pachet care conține `simplera` și text care conține cel puțin o cifră.
- Log-ul este activ doar în build-uri **debug**.
- Eventul nativ este expus și în JS (în `console.log`) prin `lib/simplera-listener.ts`.

Pași:

1. Regenerează proiectul Android după update de config plugin:

```bash
nvm use
npm run prebuild -- -p android
```

2. Rulează dev build pe device:

```bash
nvm use
npm run run:android
```

Dacă vezi eroarea `configs.toReversed is not a function`, shell-ul a pornit cu un Node prea vechi. Proiectul are `.nvmrc` și trebuie rulat cu `node >= 20`.

3. Activează access în telefon:
- `Settings -> Notifications -> Notification access`
- activează aplicația `Glucontrol`

4. Verifică log-urile:

```bash
adb logcat | rg SIMPLERA_LISTENER
```

5. Verifică și log în Metro / RN console:
- când notificarea este capturată, vei vedea formatul:
  `[Simplera] <timestamp> | <package> | <text>`


