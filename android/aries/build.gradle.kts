plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "com.aries11.app"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.aries11.app"
        minSdk = 26
        targetSdk = 35
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }
    signingConfigs {
        create("mg") {
            val ks = System.getenv("MG_KS_FILE")
            if (!ks.isNullOrBlank()) { storeFile = file(ks); storePassword = System.getenv("MG_KS_PASS"); keyAlias = System.getenv("MG_KS_ALIAS") ?: "mg"; keyPassword = System.getenv("MG_KS_PASS") }
            else { storeFile = file("../app/mg-release.jks"); storePassword = "mgpro2026"; keyAlias = "mg"; keyPassword = "mgpro2026" }
        }
    }
    buildTypes { release { isMinifyEnabled = false; signingConfig = signingConfigs.getByName("mg") } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
dependencies { implementation("androidx.core:core-ktx:1.15.0") }
dependencies { testImplementation("junit:junit:4.13.2") }
tasks.withType<Test> { testLogging { showStandardStreams = true; events("passed", "failed") }; environment("XAU_CSV", System.getenv("XAU_CSV") ?: "") }
