# MusicX release rules. AndroidX/Media3/OkHttp/Coil ship their own consumer rules;
# keep the app's kotlinx.serialization serializers and generated companions intact.

-keepattributes *Annotation*, InnerClasses, EnclosingMethod, Signature

-keep,includedescriptorclasses class com.musicx.app.**$$serializer { *; }
-keepclassmembers class com.musicx.app.** {
    *** Companion;
}
-keepclasseswithmembers class com.musicx.app.** {
    kotlinx.serialization.KSerializer serializer(...);
}
