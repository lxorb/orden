import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

val keystoreProperties = Properties().apply {
    val propFile = rootProject.file("keystore.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

val ordenApp = (findProperty("ordenApp") as String?) ?: "orden"
val ordenApps = mapOf(
    "orden" to Triple("so.orden.Orden", "Orden", "orden"),
    "notes" to Triple("so.orden.Orden", "Orden Notes", "orden"),
    "todo" to Triple("so.orden.todo", "Orden Todo", "orden-todo"),
    "chat" to Triple("so.orden.chat", "Orden Chat", "orden-chat"),
    "track" to Triple("so.orden.track", "Orden Track", "orden-track"),
)
val (ordenId, ordenLabel, ordenScheme) = ordenApps[ordenApp] ?: error("ordenApp=$ordenApp is not an Orden app")
val ordenFcm = ordenApp == "orden" || ordenApp == "chat"
val ordenPush = ordenApp == "chat"
val ordenFirebase: Map<String, String> = file("google-services.json").takeIf { ordenFcm && it.exists() }?.let { found ->
    val json = groovy.json.JsonSlurper().parse(found) as Map<*, *>
    val project = json["project_info"] as Map<*, *>
    val client = (json["client"] as List<*>).map { it as Map<*, *> }.firstOrNull {
        ((it["client_info"] as Map<*, *>)["android_client_info"] as Map<*, *>)["package_name"] == ordenId
    } ?: error("google-services.json has no Android app $ordenId")
    mapOf(
        "APP_ID" to (client["client_info"] as Map<*, *>)["mobilesdk_app_id"],
        "API_KEY" to ((client["api_key"] as List<*>).first() as Map<*, *>)["current_key"],
        "PROJECT_ID" to project["project_id"],
        "SENDER_ID" to project["project_number"],
    ).mapValues { it.value?.toString() ?: "" }
} ?: emptyMap()

android {
    compileSdk = 36
    namespace = "so.orden.Orden"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        manifestPlaceholders["ordenScheme"] = ordenScheme
        applicationId = ordenId
        resValue("string", "app_name", ordenLabel)
        resValue("string", "main_activity_title", ordenLabel)
        buildConfigField("boolean", "ORDEN_TEXT_FOLLOWS", "${ordenApp != "orden"}")
        for (name in listOf("APP_ID", "API_KEY", "PROJECT_ID", "SENDER_ID")) {
            val held = ordenFirebase[name] ?: ""
            buildConfigField("String", "ORDEN_FIREBASE_$name", "\"${held.replace("\\", "").replace("\"", "")}\"")
        }
        minSdk = 24
        targetSdk = 36
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    signingConfigs {
        if (keystoreProperties.containsKey("storeFile")) {
            create("release") {
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            signingConfigs.findByName("release")?.let { signingConfig = it }
            isMinifyEnabled = true
            proguardFiles(
                *fileTree(".") { include("**/*.pro") }
                    .plus(getDefaultProguardFile("proguard-android-optimize.txt"))
                    .toList().toTypedArray()
            )
        }
    }
    sourceSets {
        getByName("main") {
            java.srcDir("src/${if (ordenPush) "chat" else "nopush"}/java")
        }
        for (kind in listOf("debug", "release")) {
            getByName(kind) {
                manifest.srcFile("src/$ordenApp/AndroidManifest.xml")
                res.srcDir("src/$ordenApp/res")
            }
        }
    }
    kotlinOptions {
        jvmTarget = "1.8"
    }
    buildFeatures {
        buildConfig = true
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    implementation("androidx.security:security-crypto:1.1.0")
    if (ordenFcm) implementation("com.google.firebase:firebase-messaging:24.1.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = "tauri.build.gradle.kts")