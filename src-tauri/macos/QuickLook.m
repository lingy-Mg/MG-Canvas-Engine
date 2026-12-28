#import <Foundation/Foundation.h>
#import <arpa/inet.h>
#import <ImageIO/ImageIO.h>
#import <fcntl.h>
#import <sys/stat.h>
#import <unistd.h>
#ifdef MG_THUMBNAIL
#import <QuickLookThumbnailing/QuickLookThumbnailing.h>
#else
#import <QuickLookUI/QuickLookUI.h>
#endif

// Match zip_comment.rs and board-thumbnail.ts. Read at most the ZIP end record
// and its comment. No project extraction, external resources or password prompts.
static NSData *BoardPNG(NSURL *url) {
    if (!url.isFileURL) return nil;
    int fd = open(url.fileSystemRepresentation, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
    if (fd < 0) return nil;
    struct stat st;
    unsigned char magic[4];
    NSMutableData *tail = nil;
    if (!fstat(fd, &st) && S_ISREG(st.st_mode) && st.st_size >= 22 &&
        pread(fd, magic, 4, 0) == 4 && !memcmp(magic, "PK\003\004", 4)) {
        size_t count = MIN(st.st_size, 22 + UINT16_MAX);
        tail = [NSMutableData dataWithLength:count];
        if (pread(fd, tail.mutableBytes, count, st.st_size - count) != (ssize_t)count) tail = nil;
    }
    close(fd);
    if (!tail) return nil;

    const uint8_t *bytes = tail.bytes;
    const char prefix[] = "MGCANVAS-PNG/1:";
    for (NSInteger i = (NSInteger)tail.length - 22; i >= 0; --i) {
        if (memcmp(bytes + i, "PK\005\006", 4)) continue;
        size_t size = bytes[i + 20] | (bytes[i + 21] << 8);
        if (i + 22 + size != tail.length) continue;
        if (size < sizeof(prefix) || memcmp(bytes + i + 22, prefix, sizeof(prefix) - 1)) return nil;
        NSData *encoded = [tail subdataWithRange:NSMakeRange(i + 22 + sizeof(prefix) - 1,
                                                             size - (sizeof(prefix) - 1))];
        NSData *png = [[NSData alloc] initWithBase64EncodedData:encoded options:0];
        if (png.length < 33 || memcmp(png.bytes, "\211PNG\r\n\032\n\0\0\0\rIHDR", 16)) return nil;
        uint32_t dimensions[2];
        memcpy(dimensions, (const uint8_t *)png.bytes + 16, sizeof(dimensions));
        for (int j = 0; j < 2; ++j) {
            uint32_t side = ntohl(dimensions[j]);
            if (side == 0 || side > 256) return nil;
        }
        return png;
    }
    return nil;
}

static CGImageRef BoardImage(NSURL *url) CF_RETURNS_RETAINED {
    NSData *png = BoardPNG(url);
    if (!png) return NULL;
    CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)png, NULL);
    if (!source) return NULL;
    CGImageRef image = NULL;
    if (CGImageSourceGetCount(source) == 1 &&
        CGImageSourceGetStatusAtIndex(source, 0) == kCGImageStatusComplete) {
        image = CGImageSourceCreateImageAtIndex(source, 0, NULL);
    }
    CFRelease(source);
    return image;
}

static NSError *NoPreview(void) {
    return [NSError errorWithDomain:NSCocoaErrorDomain code:NSFeatureUnsupportedError userInfo:nil];
}

#ifdef MG_THUMBNAIL
@interface MGThumbnail : QLThumbnailProvider
@end

@implementation MGThumbnail
- (void)provideThumbnailForFileRequest:(QLFileThumbnailRequest *)request
                     completionHandler:(void (^)(QLThumbnailReply *, NSError *))handler {
    CGImageRef image = BoardImage(request.fileURL);
    if (!image) { handler(nil, NoPreview()); return; }
    CGFloat w = CGImageGetWidth(image), h = CGImageGetHeight(image);
    CGFloat scale = MIN(request.maximumSize.width / w, request.maximumSize.height / h);
    CGSize size = CGSizeMake(w * scale, h * scale);
    // The reply's drawing block may run after this method returns.
    id owner = CFBridgingRelease(image);
    handler([QLThumbnailReply replyWithContextSize:size drawingBlock:^BOOL(CGContextRef context) {
        CGContextDrawImage(context, (CGRect){CGPointZero, size}, (__bridge CGImageRef)owner);
        return YES;
    }], nil);
}
@end
#else
@interface MGPreview : QLPreviewProvider <QLPreviewingController>
@end

@implementation MGPreview
- (void)providePreviewForFileRequest:(QLFilePreviewRequest *)request
                   completionHandler:(void (^)(QLPreviewReply *, NSError *))handler {
    CGImageRef image = BoardImage(request.fileURL);
    if (!image) { handler(nil, NoPreview()); return; }
    CGSize size = CGSizeMake(CGImageGetWidth(image), CGImageGetHeight(image));
    id owner = CFBridgingRelease(image);
    handler([[QLPreviewReply alloc] initWithContextSize:size isBitmap:YES
        drawingBlock:^BOOL(CGContextRef context, QLPreviewReply *reply, NSError **error) {
            CGContextDrawImage(context, (CGRect){CGPointZero, size}, (__bridge CGImageRef)owner);
            return YES;
        }], nil);
}
@end
#endif
