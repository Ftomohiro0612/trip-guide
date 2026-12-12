import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val memorips = Properties().apply {
    val file = rootProject.file("memorips.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
fun cfg(name: String, env: String): String =
    (memorips.getProperty(name) ?: System.getenv(env) ?: "").trim()

android {
    namespace = "com.memorips.autovisit"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.memorips.autovisit"
        minSdk = 29
        targetSdk = 35
        versionCode = 2
        versionName = "0.1.1"
        buildConfigField("String", "SUPABASE_URL", "\"${cfg("supabaseUrl", "NEXT_PUBLIC_SUPABASE_URL")}\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"${cfg("supabaseAnonKey", "NEXT_PUBLIC_SUPABASE_ANON_KEY")}\"")
        buildConfigField("String", "SITE_URL", "\"https://memorips.com\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

val buildFacilitiesAsset by tasks.registering(Exec::class) {
    description = "Generates assets/facilities.json from data/facilities_data.json"
    workingDir = rootProject.projectDir
    commandLine("node", "scripts/build-facilities-asset.mjs")
    inputs.file(rootProject.file("../data/facilities_data.json"))
    inputs.file(rootProject.file("scripts/build-facilities-asset.mjs"))
    outputs.file(layout.projectDirectory.file("src/main/assets/facilities.json"))
}
tasks.named("preBuild") { dependsOn(buildFacilitiesAsset) }

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.exifinterface:exifinterface:1.3.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    testImplementation("junit:junit:4.13.2")
}
