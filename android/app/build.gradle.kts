plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.metalguardian.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.metalguardian.app"
        minSdk = 26
        targetSdk = 35
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }

    // V13: the signing key comes from GitHub Secrets (MG_KEYSTORE_B64 + MG_KEY_PASS, decoded by apk.yml).
    // Until those secrets exist, the old key in the repo is used so updates still install over the old app.
    signingConfigs {
        create("mg") {
            val ks = System.getenv("MG_KS_FILE")
            if (!ks.isNullOrBlank()) {
                storeFile = file(ks)
                storePassword = System.getenv("MG_KS_PASS")
                keyAlias = System.getenv("MG_KS_ALIAS") ?: "mg"
                keyPassword = System.getenv("MG_KS_PASS")
            } else {
                storeFile = file("mg-release.jks")
                storePassword = "mgpro2026"
                keyAlias = "mg"
                keyPassword = "mgpro2026"
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("mg")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.gms:play-services-wearable:18.2.0")
}
