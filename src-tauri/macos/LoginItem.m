#import <AppKit/AppKit.h>

// Service Management starts a newly registered login item immediately as
// well as on subsequent logins. Never reopen an existing editor on either path.
int main(void) {
    @autoreleasepool {
        NSURL *app = NSBundle.mainBundle.bundleURL;
        for (int i = 0; i < 4; i++) app = app.URLByDeletingLastPathComponent;
        NSString *identifier = [NSBundle bundleWithURL:app].bundleIdentifier;
        if (![identifier isEqualToString:@"app.mgcanvas.desktop"] ||
            [NSRunningApplication runningApplicationsWithBundleIdentifier:identifier].count) return 0;

        NSWorkspaceOpenConfiguration *config = NSWorkspaceOpenConfiguration.configuration;
        config.activates = NO;
        config.addsToRecentItems = NO;
        config.arguments = @[@"--prewarm"];
        [NSWorkspace.sharedWorkspace openApplicationAtURL:app configuration:config
            completionHandler:^(NSRunningApplication *running, NSError *error) {
                // A nonzero exit would make launchd continually retry a broken install.
                if (error) NSLog(@"Map It Out: %@", error.localizedDescription);
                exit(0);
            }];
        [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:30]];
    }
    return 0;
}
