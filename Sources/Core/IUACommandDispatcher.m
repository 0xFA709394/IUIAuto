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

#import "IUACommandDispatcher.h"
#import "IUALogger.h"

static const NSUInteger kIUAMaxPendingCommands = 100;
static const NSUInteger kIUAMaxCompletedCommands = 128;
static const NSUInteger kIUAMaxCachedResultBytes = 64 * 1024;

@interface IUACommandDispatcher ()
@property (nonatomic, strong) NSMutableDictionary<NSString *, IUAActionHandler> *handlers;
@property (nonatomic, strong) NSMutableArray<IUACommand *> *pendingCommands;
@property (nonatomic, strong, nullable) IUACommand *executingCommand;
@property (nonatomic, strong) NSMutableSet<NSString *> *activeCommandIds;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSMutableArray<void (^)(IUACommandResult *)> *> *completionListeners;
@property (nonatomic, strong) NSMutableDictionary<NSString *, IUACommandResult *> *completedResults;
@property (nonatomic, strong) NSMutableArray<NSString *> *completedCommandIds;
@property (nonatomic, assign) BOOL executing;
@end

@implementation IUACommandDispatcher

- (instancetype)init {
    if (self = [super init]) {
        _handlers = [NSMutableDictionary dictionary];
        _pendingCommands = [NSMutableArray array];
        _activeCommandIds = [NSMutableSet set];
        _completionListeners = [NSMutableDictionary dictionary];
        _completedResults = [NSMutableDictionary dictionary];
        _completedCommandIds = [NSMutableArray array];
    }
    return self;
}

- (void)registerHandler:(NSString *)action handler:(IUAActionHandler)handler {
    if (action.length == 0 || !handler) {
        return;
    }
    self.handlers[action] = [handler copy];
}

- (NSArray<NSString *> *)registeredActions {
    return [self.handlers.allKeys sortedArrayUsingSelector:@selector(compare:)];
}

- (NSDictionary<NSString *, id> *)capabilities {
    return @{@"queueCapacity" : @(kIUAMaxPendingCommands),
             @"completedCommandLimit" : @(kIUAMaxCompletedCommands),
             @"maxCachedResultBytes" : @(kIUAMaxCachedResultBytes)};
}

NSString *const IUACommandDispatcherBusyDidChangeNotification = @"IUACommandDispatcherBusyDidChangeNotification";

- (void)postBusyChange:(BOOL)busy {
    [[NSNotificationCenter defaultCenter] postNotificationName:IUACommandDispatcherBusyDidChangeNotification
                                                        object:self
                                                      userInfo:@{@"busy" : @(busy)}];
}

- (void)dispatchCommand:(IUACommand *)command completion:(void (^)(IUACommandResult *result))completion {
    if (!command) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        void (^listener)(IUACommandResult *) = completion ?: ^(IUACommandResult *result) {};
        IUACommandResult *cached = self.completedResults[command.commandId];
        if (cached) {
            listener(cached);
            return;
        }
        if ([self.completedCommandIds containsObject:command.commandId]) {
            listener([IUACommandResult resultForCommand:command ok:NO data:nil
                    errorText:@"duplicate command id: original result is too large to replay" elapsed:0]);
            return;
        }
        if ([self.activeCommandIds containsObject:command.commandId]) {
            [self.completionListeners[command.commandId] addObject:listener];
            return;
        }
        if (self.pendingCommands.count >= kIUAMaxPendingCommands) {
            listener([IUACommandResult resultForCommand:command ok:NO
                    data:@{@"queueCapacity" : @(kIUAMaxPendingCommands)}
                    errorText:[NSString stringWithFormat:@"command queue full (capacity=%lu)", (unsigned long)kIUAMaxPendingCommands]
                    elapsed:0]);
            return;
        }
        [self.activeCommandIds addObject:command.commandId];
        self.completionListeners[command.commandId] = [NSMutableArray arrayWithObject:[listener copy]];
        [self.pendingCommands addObject:command];
        [self drainOnMainThread];
    });
}

- (IUACommandResult *)completeCommand:(IUACommand *)command
                                   ok:(BOOL)ok
                                 data:(nullable NSDictionary<NSString *, id> *)data
                            errorText:(nullable NSString *)errorText
                              elapsed:(NSTimeInterval)elapsed {
    IUACommandResult *result = [IUACommandResult resultForCommand:command ok:ok data:data errorText:errorText elapsed:elapsed];
    NSUInteger estimatedBytes = [result.jsonDictionary description].length;
    if (estimatedBytes <= kIUAMaxCachedResultBytes) {
        self.completedResults[command.commandId] = result;
    }
    [self.completedCommandIds addObject:command.commandId];
    if (self.completedCommandIds.count > kIUAMaxCompletedCommands) {
        NSString *expiredId = self.completedCommandIds.firstObject;
        [self.completedCommandIds removeObjectAtIndex:0];
        [self.completedResults removeObjectForKey:expiredId];
    }

    NSArray<void (^)(IUACommandResult *)> *listeners = [self.completionListeners[command.commandId] copy];
    [self.completionListeners removeObjectForKey:command.commandId];
    [self.activeCommandIds removeObject:command.commandId];
    for (void (^listener)(IUACommandResult *) in listeners) {
        listener(result);
    }
    return result;
}

- (void)statusWithCompletion:(void (^)(NSDictionary<NSString *, id> *status))completion {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!completion) return;
        completion(@{
            @"executing" : @(self.executing),
            @"executingCommandId" : self.executingCommand.commandId ?: @"",
            @"executingAction" : self.executingCommand.action ?: @"",
            @"queuedCount" : @(self.pendingCommands.count),
            @"queuedCommandIds" : [self.pendingCommands valueForKey:@"commandId"],
            @"queueCapacity" : @(kIUAMaxPendingCommands),
            @"cachedResultCount" : @(self.completedResults.count),
        });
    });
}

- (void)cancelQueuedCommandWithId:(NSString *)commandId
                       completion:(void (^)(NSDictionary<NSString *, id> *status))completion {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!completion) return;
        if (commandId.length == 0) {
            completion(@{@"commandId" : @"", @"status" : @"invalid", @"cancelled" : @NO});
            return;
        }
        if ([self.executingCommand.commandId isEqualToString:commandId]) {
            completion(@{@"commandId" : commandId, @"status" : @"executing", @"cancelled" : @NO});
            return;
        }
        NSUInteger index = [self.pendingCommands indexOfObjectPassingTest:^BOOL(IUACommand *command, NSUInteger idx, BOOL *stop) {
            return [command.commandId isEqualToString:commandId];
        }];
        if (index != NSNotFound) {
            IUACommand *command = self.pendingCommands[index];
            [self.pendingCommands removeObjectAtIndex:index];
            [self completeCommand:command ok:NO data:@{@"status" : @"cancelled"}
                        errorText:@"cancelled before execution" elapsed:0];
            completion(@{@"commandId" : commandId, @"status" : @"cancelled", @"cancelled" : @YES});
            return;
        }
        NSString *status = [self.completedCommandIds containsObject:commandId] ? @"completed" : @"not_found";
        completion(@{@"commandId" : commandId, @"status" : status, @"cancelled" : @NO});
    });
}

/// 主线程逐条执行；当前指令完成（或超时）后自动取下一条
- (void)drainOnMainThread {
    NSAssert([NSThread isMainThread], @"必须在主线程");

    if (self.executing) {
        return;
    }
    if (self.pendingCommands.count == 0) {
        return;
    }

    IUACommand *command = self.pendingCommands.firstObject;
    [self.pendingCommands removeObjectAtIndex:0];
    self.executingCommand = command;

    IUAActionHandler handler = self.handlers[command.action];
    if (!handler) {
        IUALogWarn(@"未注册的动作: %@（可用: %@）", command.action, [self registeredActions]);
        [self completeCommand:command ok:NO data:nil
                    errorText:[NSString stringWithFormat:@"unknown action: %@", command.action] elapsed:0];
        self.executingCommand = nil;
        dispatch_async(dispatch_get_main_queue(), ^{ [self drainOnMainThread]; });
        return;
    }

    self.executing = YES;
    [self postBusyChange:YES];
    CFAbsoluteTime start = CFAbsoluteTimeGetCurrent();

    // 先到先得：超时 guard 与真实完成竞争，仅一方生效
    __block BOOL finished = NO;
    __weak typeof(self) weakSelf = self;

    void (^finishOnMain)(BOOL, NSDictionary *, NSString *) = ^(BOOL ok, NSDictionary<NSString *, id> * _Nullable data, NSString * _Nullable errorMessage) {
        if (finished) {
            IUALogWarn(@"指令 %@(%@) 迟到结果已丢弃", command.commandId, command.action);
            return;
        }
        finished = YES;

        NSTimeInterval elapsed = CFAbsoluteTimeGetCurrent() - start;
        IUALogInfo(@"指令 %@(%@) %@ 耗时 %.0fms", command.commandId, command.action, ok ? @"成功" : @"失败", elapsed * 1000);

        __strong typeof(weakSelf) strongSelf = weakSelf;
        [strongSelf completeCommand:command ok:ok data:data errorText:errorMessage elapsed:elapsed];
        strongSelf.executingCommand = nil;
        strongSelf.executing = NO;
        [strongSelf postBusyChange:NO];
        // 异步展开下一条，避免大量同步完成的指令造成递归栈增长
        dispatch_async(dispatch_get_main_queue(), ^{ [strongSelf drainOnMainThread]; });
    };
    void (^finish)(BOOL, NSDictionary *, NSString *) = ^(BOOL ok, NSDictionary<NSString *, id> * _Nullable data, NSString * _Nullable errorMessage) {
        // 所有 handler 完成回调统一回主线程；避免 open_url 等第三方回调线程破坏队列状态
        if ([NSThread isMainThread]) {
            finishOnMain(ok, data, errorMessage);
        } else {
            dispatch_async(dispatch_get_main_queue(), ^{
                finishOnMain(ok, data, errorMessage);
            });
        }
    };

    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(command.timeout * NSEC_PER_SEC)),
                   dispatch_get_main_queue(), ^{
        // 正常完成时超时 guard 仍会到期；先检查再调用，避免每条成功指令都产生
        // "迟到结果已丢弃" 的误报警告（真正的迟到结果由 finish 内部记录）
        if (finished) {
            return;
        }
        finish(NO, nil, [NSString stringWithFormat:@"timeout after %.1fs", command.timeout]);
    });

    IUALogDebug(@"执行指令 %@(%@) params=%@", command.commandId, command.action, command.params);
    handler(command, finish);
}

@end
