//
//  IUAScreenshotService_compare.m
//  IUIAUTO
//
//  screenshot_compare 的像素对比实现（独立文件避免主文件膨胀）
//

#import "IUAScreenshotService.h"
#import "IUAViewIntrospector.h"
#import "IUALogger.h"

static const size_t kIUAMaxComparePixels = 16 * 1024 * 1024;

@implementation IUAScreenshotService (Compare)

+ (NSUInteger)maxComparePixels {
    return kIUAMaxComparePixels;
}

+ (nullable NSDictionary<NSString *, id> *)compareWithBaselineBase64:(NSString *)baselineBase64
                                                    thresholdPercent:(CGFloat)threshold {
    return [self compareWithBaselineBase64:baselineBase64 thresholdPercent:threshold pixelTolerance:24];
}

+ (nullable NSDictionary<NSString *, id> *)compareWithBaselineBase64:(NSString *)baselineBase64
                                                    thresholdPercent:(CGFloat)threshold
                                                      pixelTolerance:(NSUInteger)pixelTolerance {
    UIWindow *window = [IUAViewIntrospector keyWindow];
    if (!window) return nil;

    NSData *baselineData = [[NSData alloc] initWithBase64EncodedString:baselineBase64 options:0];
    if (!baselineData) {
        IUALogError(@"对比失败: 基线图无法解码");
        return nil;
    }
    CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)baselineData, NULL);
    if (!source) return nil;

    NSDictionary *properties = (__bridge_transfer NSDictionary *)CGImageSourceCopyPropertiesAtIndex(source, 0, NULL);
    size_t bw = [properties[(__bridge NSString *)kCGImagePropertyPixelWidth] unsignedLongLongValue];
    size_t bh = [properties[(__bridge NSString *)kCGImagePropertyPixelHeight] unsignedLongLongValue];
    if (bw == 0 || bh == 0 || bw > kIUAMaxComparePixels || bh > kIUAMaxComparePixels || bw * bh > kIUAMaxComparePixels) {
        CFRelease(source);
        return @{@"error" : @"baselineTooLarge", @"tooLarge" : @YES,
                 @"maxPixels" : @(kIUAMaxComparePixels),
                 @"baseline" : @{@"width" : @(bw), @"height" : @(bh)}};
    }

    CGImageRef cgBaseline = CGImageSourceCreateImageAtIndex(source, 0, NULL);
    CFRelease(source);
    if (!cgBaseline) return nil;

    UIGraphicsImageRendererFormat *format = [UIGraphicsImageRendererFormat defaultFormat];
    format.scale = UIScreen.mainScreen.scale;
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:window.bounds.size format:format];
    UIImage *current = [renderer imageWithActions:^(UIGraphicsImageRendererContext *ctx) {
        [window drawViewHierarchyInRect:window.bounds afterScreenUpdates:YES];
    }];
    CGImageRef cgCurrent = current.CGImage;
    if (!cgCurrent) {
        CGImageRelease(cgBaseline);
        return nil;
    }

    size_t cw = CGImageGetWidth(cgCurrent), ch = CGImageGetHeight(cgCurrent);
    if (cw == 0 || ch == 0 || cw > kIUAMaxComparePixels || ch > kIUAMaxComparePixels || cw * ch > kIUAMaxComparePixels) {
        CGImageRelease(cgBaseline);
        return @{@"error" : @"currentTooLarge", @"tooLarge" : @YES,
                 @"maxPixels" : @(kIUAMaxComparePixels),
                 @"current" : @{@"width" : @(cw), @"height" : @(ch)}};
    }
    if (cw != bw || ch != bh) {
        CGImageRelease(cgBaseline);
        return @{@"sizeMismatch" : @YES,
                 @"current" : @{@"width" : @(cw), @"height" : @(ch)},
                 @"baseline" : @{@"width" : @(bw), @"height" : @(bh)}};
    }

    static const size_t kBytesPerPixel = 4;
    size_t bytesPerRow = cw * kBytesPerPixel;
    NSMutableData *curBuf = [NSMutableData dataWithLength:bytesPerRow * ch];
    NSMutableData *baseBuf = [NSMutableData dataWithLength:bytesPerRow * ch];
    CGColorSpaceRef rgbSpace = CGColorSpaceCreateDeviceRGB();
    CGContextRef ctxC = CGBitmapContextCreate(curBuf.mutableBytes, cw, ch, 8, bytesPerRow,
                            rgbSpace, (CGBitmapInfo)kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big);
    CGContextRef ctxB = CGBitmapContextCreate(baseBuf.mutableBytes, cw, ch, 8, bytesPerRow,
                            rgbSpace, (CGBitmapInfo)kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big);
    CGColorSpaceRelease(rgbSpace);
    if (!ctxC || !ctxB) {
        if (ctxC) CGContextRelease(ctxC);
        if (ctxB) CGContextRelease(ctxB);
        CGImageRelease(cgBaseline);
        return nil;
    }
    CGContextDrawImage(ctxC, CGRectMake(0, 0, cw, ch), cgCurrent);
    CGContextDrawImage(ctxB, CGRectMake(0, 0, cw, ch), cgBaseline);
    CGContextRelease(ctxC);
    CGContextRelease(ctxB);
    CGImageRelease(cgBaseline);

    const uint8_t *pCur = curBuf.bytes;
    const uint8_t *pBase = baseBuf.bytes;
    size_t totalPixels = cw * ch;
    size_t diffPixels = 0;
    size_t minX = cw, minY = ch, maxX = 0, maxY = 0;
    NSUInteger tolerance = MIN(pixelTolerance, (NSUInteger)255);
    for (size_t i = 0; i < totalPixels; i++) {
        const uint8_t *c = pCur + i * kBytesPerPixel;
        const uint8_t *b = pBase + i * kBytesPerPixel;
        if (abs((int)c[0] - (int)b[0]) > (int)tolerance ||
            abs((int)c[1] - (int)b[1]) > (int)tolerance ||
            abs((int)c[2] - (int)b[2]) > (int)tolerance) {
            size_t x = i % cw, y = i / cw;
            minX = MIN(minX, x);
            minY = MIN(minY, y);
            maxX = MAX(maxX, x);
            maxY = MAX(maxY, y);
            diffPixels++;
        }
    }

    double diffPercent = (double)diffPixels / (double)totalPixels * 100.0;
    CGFloat safeThreshold = MIN(MAX(threshold, 0), 100);
    BOOL pass = diffPercent <= (double)safeThreshold;
    id diffRect = [NSNull null];
    if (diffPixels > 0) {
        diffRect = @{@"x" : @(minX), @"y" : @(minY),
                     @"width" : @(maxX - minX + 1), @"height" : @(maxY - minY + 1)};
    }
    return @{
        @"pass" : @(pass),
        @"diffPercent" : @(round(diffPercent * 1000) / 1000),
        @"diffPixels" : @(diffPixels),
        @"totalPixels" : @(totalPixels),
        @"diffRect" : diffRect,
        @"thresholdPercent" : @(safeThreshold),
        @"channelTolerance" : @(tolerance),
        @"width" : @(cw),
        @"height" : @(ch),
    };
}

@end
