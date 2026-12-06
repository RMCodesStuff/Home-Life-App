plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val runNumber = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull() ?: 1

android {
    namespace = "io.github.rmcodesstuff.homelife.widget"
    compileSdk = 34

    defaultConfig {
        applicationId = "io.github.rmcodesstuff.homelife.widget"
        minSdk = 26
        targetSdk = 34
        versionCode = runNumber
        versionName = "1.$runNumber"
    }

    // Intentionally public: a personal sideloaded app needs a stable signature so updates install over each other.
    signingConfigs {
        create("release") {
            storeFile = rootProject.file("keystore/sideload.jks")
            storePassword = "homelife"
            keyAlias = "sideload"
            keyPassword = "homelife"
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = false
        }
    }

    // data/ at the repo root holds verses.json (bundled as an asset). If it is missing the verse line simply hides.
    sourceSets.getByName("main").assets.srcDir(rootProject.file("../data"))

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
    implementation("androidx.work:work-runtime-ktx:2.9.1")
}
