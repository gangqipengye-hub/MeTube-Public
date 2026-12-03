package cn.yingku;

import org.junit.jupiter.api.Test;

class DesktopDiagnosticsTests {
 @Test void freshAndIncompleteImage()throws Exception{DesktopDiagnosticsFixture.freshAndIncompleteImage();}
 @Test void partialStateAndSavedPort()throws Exception{DesktopDiagnosticsFixture.partialStateAndSavedPort();}
 @Test void configuredAndPendingState()throws Exception{DesktopDiagnosticsFixture.configuredAndPendingState();}
 @Test void mediaPresenceAndTraversal()throws Exception{DesktopDiagnosticsFixture.mediaPresenceAndTraversal();}
 @Test void backupVerificationAndTamper()throws Exception{DesktopDiagnosticsFixture.backupVerificationAndTamper();}
 @Test void invalidStateAndExistingMedia()throws Exception{DesktopDiagnosticsFixture.invalidStateAndExistingMedia();}
 @Test void linkedMediaRefused()throws Exception{DesktopDiagnosticsFixture.linkedMediaRefused();}
}
