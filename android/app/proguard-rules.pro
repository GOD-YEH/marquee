# kotlinx.serialization: keep generated serializers for the Jellyfin models.
-keepattributes *Annotation*, InnerClasses
-keepclassmembers class io.github.godyeh.marquee.** {
    *** Companion;
}
-keepclasseswithmembers class io.github.godyeh.marquee.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
