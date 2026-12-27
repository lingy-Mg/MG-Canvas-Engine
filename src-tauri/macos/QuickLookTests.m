// Exercise the same reader as both extensions, without changing Finder settings.
#import "QuickLook.m"

static BOOL readable(NSURL *url, NSData *file) {
    NSCAssert([file writeToURL:url atomically:YES], @"Could not create board fixture");
    CGImageRef image = BoardImage(url);
    if (!image) return NO;
    CGImageRelease(image);
    return YES;
}

int main(int argc, char **argv) {
    @autoreleasepool {
        NSCAssert(argc == 2, @"Pass the repository's app/brand-icon.png");
        NSData *png = [NSData dataWithContentsOfFile:@(argv[1])];
        NSData *encoded = [png base64EncodedDataWithOptions:0];
        NSString *name = [NSString stringWithFormat:@"工程 %@.mgcanvas", NSUUID.UUID.UUIDString];
        NSURL *url = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:name]];
        // Same fixture as the Windows shell test. The preview is independent
        // of the archive size and must never require parsing the entries.
        NSMutableData *file = [NSMutableData dataWithLength:85000];
        [file replaceBytesInRange:NSMakeRange(0, 4) withBytes:"PK\003\004"];
        uint8_t end[22] = {'P', 'K', 5, 6};
        uint16_t length = 15 + encoded.length;
        end[20] = length & 255;
        end[21] = length >> 8;
        [file appendBytes:end length:sizeof(end)];
        [file appendBytes:"MGCANVAS-PNG/1:" length:15];
        [file appendData:encoded];
        NSCAssert(readable(url, file), @"Missing ZIP comment preview");
        [file replaceBytesInRange:NSMakeRange(0, 8) withBytes:"\211MGCE\r\n\032"];
        NSCAssert(!readable(url, file), @"A locked container must never show a preview");
        [file replaceBytesInRange:NSMakeRange(0, 4) withBytes:"PK\003\004"];
        [file appendBytes:"X" length:1];
        NSCAssert(!readable(url, file), @"Invalid comment length");
        file.length--;
        [file replaceBytesInRange:NSMakeRange(file.length - 1, 1) withBytes:"#"];
        NSCAssert(!readable(url, file), @"Invalid Base64");
        NSCAssert(!readable(url, NSData.data), @"Empty project");
        [[NSFileManager defaultManager] removeItemAtURL:url error:nil];
    }
    return 0;
}
