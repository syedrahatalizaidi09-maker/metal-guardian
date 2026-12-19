plugins {
    id("com.android.application")
}

// V30: "MG Trader Grid" — Watch Face Format face (no code). Shows the real clock + the panel picture from the watch app.
android {
    namespace = "com.metalguardian.app.face"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.metalguardian.app.face"
        minSdk = 33
        targetSdk = 34
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "face-1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }
    signingConfigs {
        create("mg") {
            val ks = System.getenv("MG_KS_FILE")
            if (!ks.isNullOrBlank()) {
                storeFile = file(ks)
                storePassword = System.getenv("MG_KS_PASS")
                keyAlias = System.getenv("MG_KS_ALIAS") ?: "mg"
                keyPassword = System.getenv("MG_KS_PASS")
            } else {
                storeFile = file("../app/mg-release.jks")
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
}
