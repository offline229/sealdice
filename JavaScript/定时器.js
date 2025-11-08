// ==UserScript==
// @name         定时器
// @author       Cyclop
// @version      1.0.0
// @description  多功能定时器,使用.定时 help查看说明
// @timestamp    1762617728
// @license      MIT
// @homepageURL  https://github.com/offline229/sealdice
// ==/UserScript==

class SimpleTimer {
    static __instance = null;
    timers = new Map();
    extension = null;

    constructor(ext) {
        if (SimpleTimer.__instance !== null) {
            throw new Error("SimpleTimer为单例模式");
        }
        this.extension = ext;
        SimpleTimer.__instance = this;
        
        // 从存储加载定时器
        this.loadTimers();
    }

    // 生成基于时间的编号(格式: HHMMSS)
    generateTimerId() {
        const now = new Date();
        const h = now.getHours().toString().padStart(2, '0');
        const m = now.getMinutes().toString().padStart(2, '0');
        const s = now.getSeconds().toString().padStart(2, '0');
        let baseId = h + m + s;
        
        // 如果ID已存在,添加后缀
        let counter = 0;
        let finalId = baseId;
        while (this.timers.has(finalId)) {
            counter++;
            finalId = baseId + '-' + counter;
        }
        
        return finalId;
    }

    addTimer(ctx, msg, minutes, name = null) {
        const id = this.generateTimerId();
        const endTime = Date.now() + (minutes * 60 * 1000);
        
        const timer = {
            id: id,
            endTime: endTime,
            minutes: minutes,
            name: name,
            ctx: {
                endPointId: ctx.endPoint.userId,
                guildId: msg.guildId || "",
                groupId: msg.groupId || "",
                senderId: msg.sender.userId,
                senderName: ctx.player.name,
                isPrivate: msg.messageType === "private",
                platform: msg.platform
            },
            timeoutId: null
        };

        // 设置定时器
        timer.timeoutId = setTimeout(() => {
            this.executeTimer(id);
        }, minutes * 60 * 1000);

        this.timers.set(id, timer);
        this.saveTimers();

        return id;
    }

    executeTimer(id) {
        console.log(`[定时器] 开始执行定时器: ${id}`);
        
        if (!this.timers.has(id)) {
            console.log(`[定时器] 定时器 ${id} 不存在`);
            return;
        }

        const timer = this.timers.get(id);
        
        try {
            // 构建消息内容
            let message = `${timer.minutes}分钟到啦`;
            if (timer.name) {
                message += `,${timer.name}`;
            }
            message += `\n[定时器编号: ${timer.id}]`;
            
            console.log(`[定时器] 准备发送消息: ${message}`);
            console.log(`[定时器] 目标信息:`, JSON.stringify(timer.ctx));
            
            // 获取所有端点
            let eps = seal.getEndPoints();
            let found = false;
            
            for (let i = 0; i < eps.length; i++) {
                if (eps[i].userId === timer.ctx.endPointId) {
                    found = true;
                    console.log(`[定时器] 找到匹配的端点: ${eps[i].userId}`);
                    
                    let msg = seal.newMessage();
                    
                    if (timer.ctx.isPrivate) {
                        msg.messageType = "private";
                        msg.sender.userId = timer.ctx.senderId;
                    } else {
                        msg.messageType = "group";
                        msg.groupId = timer.ctx.groupId;
                        msg.guildId = timer.ctx.guildId;
                        msg.sender.userId = timer.ctx.senderId;
                    }
                    
                    let tmpCtx = seal.createTempCtx(eps[i], msg);
                    seal.replyToSender(tmpCtx, msg, message);
                    console.log(`[定时器] 消息已发送`);
                    break;
                }
            }
            
            if (!found) {
                console.log(`[定时器] 未找到匹配的端点: ${timer.ctx.endPointId}`);
            }
        } catch (e) {
            console.log(`[定时器] 执行出错:`, e);
        }

        // 删除已执行的定时器
        this.timers.delete(id);
        this.saveTimers();
        console.log(`[定时器] 定时器 ${id} 已删除`);
    }

    cancelTimer(id) {
        if (!this.timers.has(id)) {
            return false;
        }

        const timer = this.timers.get(id);
        if (timer.timeoutId) {
            clearTimeout(timer.timeoutId);
        }
        
        this.timers.delete(id);
        this.saveTimers();
        return true;
    }

    getTimersList() {
        if (this.timers.size === 0) {
            return "当前没有运行中的定时器";
        }

        let result = "━━━ 当前定时器列表 ━━━\n";
        const now = Date.now();
        
        let index = 1;
        for (let [id, timer] of this.timers) {
            const remainingMs = timer.endTime - now;
            const remainingMin = Math.ceil(remainingMs / 60000);
            
            result += `\n${index}. [${id}]`;
            result += `\n   设置人: ${timer.ctx.senderName}`;
            result += `\n   总时长: ${timer.minutes}分钟`;
            if (timer.name) {
                result += `\n   提醒: ${timer.name}`;
            }
            result += `\n   剩余: ${remainingMin}分钟`;
            
            // 计算到期时间
            const endDate = new Date(timer.endTime);
            const timeStr = `${endDate.getHours().toString().padStart(2, '0')}:${endDate.getMinutes().toString().padStart(2, '0')}`;
            result += `\n   到期: ${timeStr}`;
            result += `\n`;
            
            index++;
        }
        
        result += `\n总计: ${this.timers.size}个定时器`;
        result += `\n━━━━━━━━━━━━━━━━`;
        
        return result;
    }

    saveTimers() {
        const data = {};
        for (let [id, timer] of this.timers) {
            // 只保存必要的数据,不保存timeoutId
            data[id] = {
                id: timer.id,
                endTime: timer.endTime,
                minutes: timer.minutes,
                name: timer.name,
                ctx: timer.ctx
            };
        }
        this.extension.storageSet("timers", JSON.stringify(data));
    }

    loadTimers() {
        try {
            const data = JSON.parse(this.extension.storageGet("timers") || '{}');
            const now = Date.now();
            
            for (let id in data) {
                const timerData = data[id];
                
                // 跳过已过期的定时器
                if (timerData.endTime <= now) {
                    continue;
                }
                
                const remainingMs = timerData.endTime - now;
                
                const timer = {
                    id: timerData.id,
                    endTime: timerData.endTime,
                    minutes: timerData.minutes,
                    name: timerData.name,
                    ctx: timerData.ctx,
                    timeoutId: setTimeout(() => {
                        this.executeTimer(timerData.id);
                    }, remainingMs)
                };
                
                this.timers.set(id, timer);
                console.log(`[定时器] 已恢复定时器 ${id}, 剩余 ${Math.ceil(remainingMs/1000)} 秒`);
            }
        } catch (e) {
            console.log("加载定时器失败:", e);
        }
    }
}

if (!seal.ext.find('定时器')) {
    const ext = seal.ext.new('定时器', 'Cyclop', '1.0.0');
    
    const cmdTimer = seal.ext.newCmdItemInfo();
    cmdTimer.name = '定时';
    cmdTimer.help = '━━━━━ 定时器使用说明 ━━━━━\n' +
        '\n【基础指令】\n' +
        '.定时 <分钟数> [提醒内容]\n' +
        '  → 创建定时器\n' +

        '.定时 列表\n' +
        '  → 查看所有运行中的定时器\n' +

        '.定时 取消 <编号>\n' +
        '  → 取消指定编号的定时器\n' +

        '.定时 help\n' +
        '  → 显示本帮助信息\n' +
        '\n━━━━━━━━━━━━━━━━━━\n' +
        '\n【使用示例】\n' +
        '\n1. 基础定时\n' +
        '.定时 15\n' +
        '→ 15分钟后提醒\n' +
        '→ 返回: 编号220003(22:00:03创建)\n' +

        '2. 带提醒内容\n' +
        '.定时 30 提醒体力恢复\n' +
        '→ 30分钟后提醒"提醒喝水"\n' +

        '3. 短时定时(支持小数)\n' +
        '.定时 0.5 提醒体力恢复\n' +
        '→ 30秒后提醒\n' +

        '4 .查看定时器\n' +
        '.定时 列表\n' +
        '→ 显示所有定时器及剩余时间\n' +

        '5. 取消定时器\n' +
        '.定时 取消 220003\n' +
        '→ 取消编号为220003的定时器\n' +
        '\n' +
        '\n━━━━━━━━━━━━━━━━━━\n' +
        '\n【编号说明】\n' +
        '• 格式: HHMMSS(时分秒)\n' +
        '• 例如: 220003 = 22:00:03创建\n' +
        '• 同一秒创建多个会自动加后缀\n' +
        '  (220003, 220003-1, 220003-2...)\n' +
        '\n【特性】\n' +
        '• 支持多个定时器同时运行\n' +
        '• 重启后自动恢复未到期定时器\n' +
        '• 自动清理已过期定时器\n' +
        '\n━━━━━━━━━━━━━━━━━━';

    cmdTimer.solve = (ctx, msg, cmdArgs) => {
        let val = cmdArgs.getArgN(1);
        
        switch (val) {
            case 'help': {
                const ret = seal.ext.newCmdExecuteResult(true);
                ret.showHelp = true;
                return ret;
            }
            
            case '列表':
            case 'list': {
                const list = SimpleTimer.__instance.getTimersList();
                seal.replyToSender(ctx, msg, list);
                return seal.ext.newCmdExecuteResult(true);
            }
            
            case '取消':
            case 'cancel': {
                const timerId = cmdArgs.getArgN(2);
                if (!timerId) {
                    seal.replyToSender(ctx, msg, "请指定要取消的定时器编号\n示例: .定时 取消 220003");
                    return seal.ext.newCmdExecuteResult(true);
                }
                
                const success = SimpleTimer.__instance.cancelTimer(timerId);
                if (success) {
                    seal.replyToSender(ctx, msg, `已取消定时器 [${timerId}]`);
                } else {
                    seal.replyToSender(ctx, msg, `定时器 [${timerId}] 不存在或已过期`);
                }
                return seal.ext.newCmdExecuteResult(true);
            }
            
            default: {
                // 创建定时器
                const minutes = parseFloat(val);
                if (isNaN(minutes) || minutes <= 0) {
                    seal.replyToSender(ctx, msg, "请输入有效的分钟数\n示例: .定时 15 或 .定时 30 提醒内容\n使用 .定时 help 查看帮助");
                    return seal.ext.newCmdExecuteResult(true);
                }

                // 获取剩余所有参数作为提醒内容
                let name = cmdArgs.getRestArgsFrom(2);
                
                // 添加定时器
                const timerId = SimpleTimer.__instance.addTimer(ctx, msg, minutes, name || null);
                
                // 回复确认消息
                let confirmMsg = `定时器创建成功`;
                confirmMsg += `\n编号: ${timerId}`;
                confirmMsg += `\n时长: ${minutes}分钟`;
                
                if (name) {
                    confirmMsg += `\n提醒: ${name}`;
                }
                
                // 计算具体时间
                const targetTime = new Date(Date.now() + minutes * 60 * 1000);
                const timeStr = `${targetTime.getHours().toString().padStart(2, '0')}:${targetTime.getMinutes().toString().padStart(2, '0')}`;
                confirmMsg += `\n到期时间: ${timeStr}`;
                
                confirmMsg += `\n\n使用 .定时 列表 查看所有定时器`;
                confirmMsg += `\n使用 .定时 取消 ${timerId} 取消此定时器`;
                
                seal.replyToSender(ctx, msg, confirmMsg);
                
                return seal.ext.newCmdExecuteResult(true);
            }
        }
    };

    // 注册命令
    ext.cmdMap['定时'] = cmdTimer;
    ext.cmdMap['timer'] = cmdTimer;

    // 注册扩展
    seal.ext.register(ext);
    
    // 创建定时器实例
    globalThis.simpleTimer = new SimpleTimer(ext);
}