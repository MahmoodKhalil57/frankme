import java.io.FileInputStream
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Release signing secrets come from android/keystore.properties (preferred, git-ignored)
// or environment variables (for CI / a .env-driven flow). Never hard-code them here.
val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystorePropsFile.exists()) FileInputStream(keystorePropsFile).use { load(it) }
}
fun secret(propKey: String, envKey: String): String? =
    keystoreProps.getProperty(propKey) ?: System.getenv(envKey)

android {
    namespace = "com.frankme.ime"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.frankme.ime"
        minSdk = 24
        targetSdk = 35 // Play requires new apps/updates to target API 35 (Android 15)
        versionCode = 3
        versionName = "0.1.0"
    }

    signingConfigs {
        create("release") {
            val store = secret("storeFile", "FRANKME_KEYSTORE")
            if (store != null) {
                storeFile = file(store)
                storePassword = secret("storePassword", "FRANKME_KEYSTORE_PASSWORD")
                keyAlias = secret("keyAlias", "FRANKME_KEY_ALIAS")
                keyPassword = secret("keyPassword", "FRANKME_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // Only attach the signing config if a keystore was actually provided,
            // so an unsigned `assembleRelease` still works for local inspection.
            val rel = signingConfigs.getByName("release")
            if (rel.storeFile != null) signingConfig = rel
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    // org.json is part of the Android platform — no extra JSON dependency needed.
}
