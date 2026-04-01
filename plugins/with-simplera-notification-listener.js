const fs = require("fs");
const path = require("path");
const {
  withAndroidManifest,
  withDangerousMod,
  createRunOncePlugin,
} = require("@expo/config-plugins");

const PLUGIN_NAME = "with-simplera-notification-listener";
const PLUGIN_VERSION = "1.0.0";
const SERVICE_CLASS_NAME = "SimpleraNotificationListenerService";
const LOG_TAG = "SIMPLERA_LISTENER";
const MODULE_CLASS_NAME = "SimpleraNotificationModule";
const PACKAGE_CLASS_NAME = "SimpleraNotificationPackage";
const EVENT_NAME = "SimpleraNotification";

function ensureListenerService(androidManifest, packageName) {
  const app = androidManifest.manifest.application?.[0];
  if (!app) return androidManifest;

  app.service = app.service || [];

  const serviceNameShort = `.${SERVICE_CLASS_NAME}`;
  const serviceNameFull = `${packageName}.${SERVICE_CLASS_NAME}`;
  const alreadyDefined = app.service.some((service) => {
    const current = service?.$?.["android:name"];
    return current === serviceNameShort || current === serviceNameFull;
  });

  if (!alreadyDefined) {
    app.service.push({
      $: {
        "android:name": serviceNameShort,
        "android:permission":
          "android.permission.BIND_NOTIFICATION_LISTENER_SERVICE",
        "android:exported": "true",
      },
      "intent-filter": [
        {
          action: [
            {
              $: {
                "android:name":
                  "android.service.notification.NotificationListenerService",
              },
            },
          ],
        },
      ],
    });
  }

  return androidManifest;
}

function insertAfterPackageLine(source, textToInsert) {
  const packageMatch = source.match(/^package[^\n]*\n/m);
  if (!packageMatch) return source;
  const insertIndex = packageMatch.index + packageMatch[0].length;
  return `${source.slice(0, insertIndex)}${textToInsert}\n${source.slice(insertIndex)}`;
}

function ensureKotlinImport(source, importLine) {
  if (source.includes(importLine)) return source;
  return insertAfterPackageLine(source, `${importLine}`);
}

function ensureJavaImport(source, importLine) {
  if (source.includes(importLine)) return source;
  return insertAfterPackageLine(source, `${importLine};`);
}

function ensureMainApplicationPackageRegistration(source) {
  if (source.includes(PACKAGE_CLASS_NAME)) return source;

  if (source.includes("val packages = PackageList(this).packages")) {
    return source.replace(
      "val packages = PackageList(this).packages",
      `val packages = PackageList(this).packages
      packages.add(${PACKAGE_CLASS_NAME}())`,
    );
  }

  if (source.includes("PackageList(this).packages.apply {")) {
    return source.replace(
      "PackageList(this).packages.apply {",
      `PackageList(this).packages.apply {
              add(${PACKAGE_CLASS_NAME}())`,
    );
  }

  if (source.includes("List<ReactPackage> packages = new PackageList(this).getPackages();")) {
    return source.replace(
      "List<ReactPackage> packages = new PackageList(this).getPackages();",
      `List<ReactPackage> packages = new PackageList(this).getPackages();
      packages.add(new ${PACKAGE_CLASS_NAME}());`,
    );
  }

  return source;
}

function buildServiceSource(packageName, packageHint) {
  const safeHint = (packageHint || "simplera").toString().trim();
  return `package ${packageName}

import android.app.Notification
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import com.facebook.react.bridge.Arguments

class ${SERVICE_CLASS_NAME} : NotificationListenerService() {
  companion object {
    private const val TAG = "${LOG_TAG}"
    private const val TARGET_PACKAGE_HINT = "${safeHint}"
    private val KNOWN_CGM_PACKAGES = setOf(
      "com.medtronic.diabetes.simplera.eu",
      "com.dexcom.g6",
      "com.dexcom.g7",
      "com.freestylelibre3.app.eu",
      "com.abbott.librelink.eu",
    )
    private const val MAX_LOG_LENGTH = 240
    private val HAS_DIGIT = Regex("\\\\d")
  }

  override fun onListenerConnected() {
    super.onListenerConnected()
    if (BuildConfig.DEBUG) {
      Log.i(TAG, "Notification listener connected.")
    }
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return

    val packageName = sbn.packageName ?: return
    if (!isSupportedCgmPackage(packageName)) return

    val message = extractMessage(sbn.notification.extras)
    val compact = message.replace(Regex("\\\\s+"), " ").trim().take(MAX_LOG_LENGTH)
    val hasDigit = HAS_DIGIT.containsMatchIn(message)
    val status = when {
      message.isBlank() -> "ignored-empty"
      !hasDigit -> "ignored-no-digit"
      else -> "accepted"
    }

    val payload = Arguments.createMap().apply {
      putString("packageName", packageName)
      putString("text", compact)
      putDouble("timestamp", sbn.postTime.toDouble())
      putBoolean("hasDigit", hasDigit)
      putString("status", status)
    }
    ${MODULE_CLASS_NAME}.emitNotification(payload)

    // Debug-only logging to avoid exposing health data in production logs.
    if (BuildConfig.DEBUG) {
      Log.d(TAG, "Simplera notification: status=$status pkg=$packageName text=$compact")
    }
  }

  private fun extractMessage(extras: Bundle?): String {
    if (extras == null) return ""
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
    val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
    val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString().orEmpty()
    val summary = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString().orEmpty()

    return listOf(title, text, bigText, summary)
      .filter { it.isNotBlank() }
      .joinToString(" ")
      .trim()
  }

  private fun isSupportedCgmPackage(packageName: String): Boolean {
    if (KNOWN_CGM_PACKAGES.contains(packageName)) return true
    // Keep hint fallback for test builds / regional package variants.
    return TARGET_PACKAGE_HINT.isNotBlank() &&
      packageName.contains(TARGET_PACKAGE_HINT, ignoreCase = true)
  }
}
`;
}

function buildModuleSource(packageName) {
  return `package ${packageName}

import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule

class ${MODULE_CLASS_NAME}(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
  companion object {
    @Volatile
    private var instance: ${MODULE_CLASS_NAME}? = null
    private const val EVENT_NAME = "${EVENT_NAME}"

    fun emitNotification(payload: WritableMap) {
      instance?.sendEvent(EVENT_NAME, payload)
    }
  }

  init {
    instance = this
  }

  override fun getName(): String = "${MODULE_CLASS_NAME}"

  @ReactMethod
  fun addListener(eventName: String) {
    // Required for RN event emitter in JS.
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for RN event emitter in JS.
  }

  @ReactMethod
  fun isNotificationAccessEnabled(promise: Promise) {
    try {
      val hasAccess = NotificationManagerCompat
        .getEnabledListenerPackages(reactApplicationContext)
        .contains(reactApplicationContext.packageName)
      if (hasAccess) {
        promise.resolve(true)
        return
      }

      val enabledListeners =
        Settings.Secure.getString(
          reactApplicationContext.contentResolver,
          "enabled_notification_listeners",
        ).orEmpty()
      val hasFallbackAccess = enabledListeners
        .split(":")
        .mapNotNull { ComponentName.unflattenFromString(it) }
        .any { it.packageName == reactApplicationContext.packageName }
      promise.resolve(hasFallbackAccess)
    } catch (_: Throwable) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun openNotificationAccessSettings() {
    try {
      val intents = listOf(
        Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS),
        Intent(Settings.ACTION_SETTINGS),
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
          data = Uri.fromParts("package", reactApplicationContext.packageName, null)
        },
      )
      val packageManager = reactApplicationContext.packageManager

      for (intent in intents) {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (intent.resolveActivity(packageManager) != null) {
          reactApplicationContext.startActivity(intent)
          return
        }
      }
    } catch (_: Throwable) {
      // ignore
    }
  }

  override fun invalidate() {
    if (instance === this) {
      instance = null
    }
    super.invalidate()
  }

  private fun sendEvent(eventName: String, payload: WritableMap) {
    reactApplicationContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(eventName, payload)
  }
}
`;
}

function buildPackageSource(packageName) {
  return `package ${packageName}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class ${PACKAGE_CLASS_NAME} : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(${MODULE_CLASS_NAME}(reactContext))
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
    return emptyList()
  }
}
`;
}

const withSimpleraNotificationListener = (config, props = {}) => {
  config = withAndroidManifest(config, (configMod) => {
    const packageName = configMod.android?.package;
    if (!packageName) {
      throw new Error(
        `${PLUGIN_NAME}: "expo.android.package" must be configured in app.json.`,
      );
    }
    configMod.modResults = ensureListenerService(
      configMod.modResults,
      packageName,
    );
    return configMod;
  });

  config = withDangerousMod(config, [
    "android",
    async (configMod) => {
      const packageName = configMod.android?.package;
      if (!packageName) return configMod;

      const packagePath = packageName.split(".").join(path.sep);
      const targetDir = path.join(
        configMod.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "java",
        packagePath,
      );
      const serviceFile = path.join(targetDir, `${SERVICE_CLASS_NAME}.kt`);
      const moduleFile = path.join(targetDir, `${MODULE_CLASS_NAME}.kt`);
      const packageFile = path.join(targetDir, `${PACKAGE_CLASS_NAME}.kt`);
      const serviceSource = buildServiceSource(packageName, props.packageHint);
      const moduleSource = buildModuleSource(packageName);
      const packageSource = buildPackageSource(packageName);

      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(serviceFile, serviceSource);
      fs.writeFileSync(moduleFile, moduleSource);
      fs.writeFileSync(packageFile, packageSource);

      const mainAppKt = path.join(targetDir, "MainApplication.kt");
      const mainAppJava = path.join(targetDir, "MainApplication.java");

      if (fs.existsSync(mainAppKt)) {
        let source = fs.readFileSync(mainAppKt, "utf8");
        source = ensureKotlinImport(source, `import ${packageName}.${PACKAGE_CLASS_NAME}`);
        source = ensureMainApplicationPackageRegistration(source);
        fs.writeFileSync(mainAppKt, source);
      } else if (fs.existsSync(mainAppJava)) {
        let source = fs.readFileSync(mainAppJava, "utf8");
        source = ensureJavaImport(source, `import ${packageName}.${PACKAGE_CLASS_NAME}`);
        source = ensureMainApplicationPackageRegistration(source);
        fs.writeFileSync(mainAppJava, source);
      }

      return configMod;
    },
  ]);

  return config;
};

module.exports = createRunOncePlugin(
  withSimpleraNotificationListener,
  PLUGIN_NAME,
  PLUGIN_VERSION,
);
