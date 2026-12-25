import org.gradle.api.GradleException

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

val releaseSigningEnvNames = listOf(
    "MUSICX_RELEASE_STORE_FILE",
    "MUSICX_RELEASE_STORE_PASSWORD",
    "MUSICX_RELEASE_KEY_ALIAS",
    "MUSICX_RELEASE_KEY_PASSWORD",
)
val releaseSigningValues = releaseSigningEnvNames.map { name ->
    providers.environmentVariable(name).orNull?.takeIf { it.isNotBlank() }
}
if (releaseSigningValues.any { it != null } && releaseSigningValues.any { it == null }) {
    throw GradleException(
        "Release signing requires all four environment variables: " +
            releaseSigningEnvNames.joinToString(", "),
    )
}
val releaseSigningConfigured = releaseSigningValues.all { it != null }
if (releaseSigningConfigured && !rootProject.file(releaseSigningValues[0]!!).exists()) {
    throw GradleException(
        "MUSICX_RELEASE_STORE_FILE does not exist: ${releaseSigningValues[0]}",
    )
}

val appVersionName = providers.gradleProperty("musicx.versionName").getOrElse("0.1.0").trim()
if (appVersionName.isEmpty()) {
    throw GradleException("musicx.versionName must not be empty")
}
val appVersionCode = providers.gradleProperty("musicx.versionCode").getOrElse("1").trim().toIntOrNull()
    ?: throw GradleException("musicx.versionCode must be a positive integer")
if (appVersionCode < 1) {
    throw GradleException("musicx.versionCode must be a positive integer")
}

// Robolectric otherwise downloads android-all-instrumented from Maven Central at test runtime,
// which bypasses Gradle and flakes on CI. Resolve it with Gradle and let Robolectric read it locally.
val robolectricRuntimeDeps by configurations.creating {
    isCanBeConsumed = false
    isCanBeResolved = true
}
val robolectricDepsDir = layout.buildDirectory.dir("robolectric-deps")
val syncRobolectricRuntimeDeps by tasks.registering(Sync::class) {
    from(robolectricRuntimeDeps)
    into(robolectricDepsDir)
}

android {
    namespace = "com.musicx.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.musicx.app"
        minSdk = 26
        targetSdk = 36
        versionCode = appVersionCode
        versionName = appVersionName
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (releaseSigningConfigured) {
            create("release") {
                storeFile = rootProject.file(releaseSigningValues[0]!!)
                storePassword = releaseSigningValues[1]
                keyAlias = releaseSigningValues[2]
                keyPassword = releaseSigningValues[3]
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            signingConfigs.findByName("release")?.let { signingConfig = it }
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

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }

    testOptions {
        unitTests.isIncludeAndroidResources = true
        animationsDisabled = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    debugImplementation(libs.androidx.compose.ui.tooling)
    debugImplementation(libs.androidx.compose.ui.test.manifest)

    implementation(libs.androidx.media3.exoplayer)
    implementation(libs.androidx.media3.session)
    implementation(libs.androidx.media3.datasource.okhttp)
    implementation(libs.androidx.media3.common)

    implementation(libs.okhttp)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.coil.compose)
    implementation(libs.coil.svg)
    implementation(libs.androidx.palette)

    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    testImplementation(platform(libs.androidx.compose.bom))
    testImplementation(libs.androidx.compose.ui.test.junit4)
    robolectricRuntimeDeps(libs.robolectric.android.all.instrumented)

    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
}

tasks.withType<Test>().configureEach {
    dependsOn(syncRobolectricRuntimeDeps)
    systemProperty("robolectric.offline", "true")
    systemProperty("robolectric.dependency.dir", robolectricDepsDir.get().asFile.absolutePath)
}
