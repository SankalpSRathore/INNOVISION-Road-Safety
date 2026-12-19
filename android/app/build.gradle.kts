plugins {
    id("com.android.application") version "8.7.3"
    id("org.jetbrains.kotlin.android") version "2.0.21"
}
android {
    namespace = "iv.connect"
    compileSdk = 35
    defaultConfig {
        applicationId = "iv.connect.live2"
        minSdk = 26
        targetSdk = 35
        versionCode = 2
        versionName = "2.0"
    }
}
dependencies {
    implementation("com.google.zxing:core:3.5.3")
}
