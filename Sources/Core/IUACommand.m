/*
MIT License

Copyright (c) 2011-Present 0xFA709394

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
 */

#import "IUACommand.h"
#import "IUAConfiguration.h"
#import <math.h>
#import <limits.h>

NSErrorDomain const IUACommandErrorDomain = @"IUACommandErrorDomain";

static BOOL IUAParseFiniteDouble(id value, double *result) {
    double number = 0;
    if ([value isKindOfClass:[NSNumber class]]) {
        number = [value doubleValue];
    } else if ([value isKindOfClass:[NSString class]]) {
        NSString *text = [(NSString *)value stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
        if (text.length == 0) return NO;
        const char *cString = text.UTF8String;
        char *end = NULL;
        number = strtod(cString, &end);
        if (!end || end == cString || *end != '\0') return NO;
    } else {
        return NO;
    }
    if (!isfinite(number)) return NO;
    if (result) *result = number;
    return YES;
}

@implementation IUACommand

+ (nullable instancetype)commandWithJSONObject:(id)jsonObject error:(NSError **)error {
    if (![jsonObject isKindOfClass:[NSDictionary class]]) {
        if (error) {
            *error = [NSError errorWithDomain:IUACommandErrorDomain code:-1
                                     userInfo:@{NSLocalizedDescriptionKey : @"指令必须是 JSON 对象"}];
        }
        return nil;
    }
    NSDictionary *dict = (NSDictionary *)jsonObject;

    NSString *commandId = dict[@"id"];
    NSString *action = dict[@"action"];
    if (![commandId isKindOfClass:[NSString class]] || commandId.length == 0 ||
        ![action isKindOfClass:[NSString class]] || action.length == 0) {
        if (error) {
            *error = [NSError errorWithDomain:IUACommandErrorDomain code:-2
                                     userInfo:@{NSLocalizedDescriptionKey : @"指令缺少 id 或 action 字段"}];
        }
        return nil;
    }

    id params = dict[@"params"];
    if (params && params != [NSNull null] && ![params isKindOfClass:[NSDictionary class]]) {
        if (error) {
            *error = [NSError errorWithDomain:IUACommandErrorDomain code:-3
                                     userInfo:@{NSLocalizedDescriptionKey : @"params 必须是 JSON 对象"}];
        }
        return nil;
    }

    IUACommand *command = [[self alloc] init];
    command.commandId = commandId;
    command.action = action;
    if ([dict[@"params"] isKindOfClass:[NSDictionary class]]) {
        command.params = dict[@"params"];
    }
    double timeout = 0;
    if (IUAParseFiniteDouble(dict[@"timeout"], &timeout)) {
        command.timeout = MIN(MAX(timeout, 0.1), [IUAConfiguration maxCommandTimeout]);
    } else {
        command.timeout = [IUAConfiguration defaultCommandTimeout];
    }
    // 等待类指令的显式 timeout 可能大于命令默认超时；自动放宽命令超时，避免
    // 客户端没有额外传 timeout 时，等待在命令层被提前截断。
    if ([command.action isEqualToString:@"wait"]) {
        double seconds = [command floatParam:@"seconds" default:0.5];
        command.timeout = MIN(MAX(command.timeout, seconds + 1.0), [IUAConfiguration maxCommandTimeout]);
    } else if ([command.action isEqualToString:@"wait_for"] ||
               [command.action isEqualToString:@"wait_for_element"] ||
               [command.action isEqualToString:@"wait_for_attribute"]) {
        double seconds = [command floatParam:@"timeout" default:10];
        command.timeout = MIN(MAX(command.timeout, seconds + 1.0), [IUAConfiguration maxCommandTimeout]);
    }
    return command;
}

- (id)paramForKey:(NSString *)key default:(nullable id)defaultObject {
    id value = self.params[key];
    return (value == nil || value == [NSNull null]) ? defaultObject : value;
}

- (CGFloat)floatParam:(NSString *)key default:(CGFloat)defaultValue {
    double value = 0;
    return IUAParseFiniteDouble([self paramForKey:key default:nil], &value) ? (CGFloat)value : defaultValue;
}

- (NSInteger)integerParam:(NSString *)key default:(NSInteger)defaultValue {
    double value = 0;
    if (!IUAParseFiniteDouble([self paramForKey:key default:nil], &value)) return defaultValue;
    if (value >= (double)NSIntegerMax) return NSIntegerMax;
    if (value <= (double)NSIntegerMin) return NSIntegerMin;
    return (NSInteger)value;
}

- (NSString * _Nullable)stringParam:(NSString *)key {
    id value = [self paramForKey:key default:nil];
    if ([value isKindOfClass:[NSString class]]) {
        return (NSString *)value;
    }
    return nil;
}

@end
