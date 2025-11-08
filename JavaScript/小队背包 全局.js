// ==UserScript==
// @name         小队背包系统
// @author       Cyclop
// @version      1.2.0
// @description  管理小队成员和队伍背包（跨群共享数据），使用 .队伍 help 查看说明
// @timestamp    1762617728
// @license      MIT
// @homepageURL  https://github.com/offline229/sealdice
// ==/UserScript==

// 将 Map 转为 JSON 字符串
function strMapToJson(strMap) {
    let obj = Object.create(null);
    for (let [k, v] of strMap) {
        obj[k] = v;
    }
    return JSON.stringify(obj);
}

// 将 JSON 字符串转为 Map
function jsonToStrMap(jsonStr) {
    let obj = JSON.parse(jsonStr);
    let strMap = new Map();
    for (let k of Object.keys(obj)) {
        strMap.set(k, obj[k]);
    }
    return strMap;
}

// 检查是否为群管理员或群主
function isGroupAdmin(ctx, msg) {
    // 检查是否为骰主
    if (ctx.privilegeLevel >= 100) {
        return true;
    }
    
    // 检查是否为 QQ 群管理员/群主
    if (msg.platform === 'QQ' && msg.messageType === 'group') {
        const role = msg.sender.groupRole;
        return role === 'admin' || role === 'owner';
    }
    
    // 其他平台使用海豹权限
    return ctx.privilegeLevel >= 40;
}

class TeamManager {
    constructor(ext) {
        this.ext = ext;
        
        // 加载队伍数据（全局共享，不区分群组）
        // { 队名: { members: [{id, name}...], normalItems: [{name, count}...], specialItems: [{name, count}...] } }
        const teamsData = ext.storageGet('teams_global') || '{}';
        this.teams = jsonToStrMap(teamsData);
        
        // 加载玩家所属队伍映射（全局共享）
        // { 玩家名: 队名 }
        const playerTeamData = ext.storageGet('playerTeam_global') || '{}';
        this.playerTeam = jsonToStrMap(playerTeamData);
    }

    // 保存数据
    save() {
        this.ext.storageSet('teams_global', strMapToJson(this.teams));
        this.ext.storageSet('playerTeam_global', strMapToJson(this.playerTeam));
    }

    // 获取玩家当前所在队伍
    getPlayerTeam(playerName) {
        return this.playerTeam.get(playerName) || null;
    }

    // 通过玩家名查找玩家信息
    findPlayerByName(playerName) {
        for (let [teamName, team] of this.teams) {
            const member = team.members.find(m => m.name === playerName);
            if (member) {
                return { teamName, member };
            }
        }
        return null;
    }

    // 批量组队（使用玩家名）
    joinTeamByNames(playerNames, teamName) {
        const results = [];
        const successPlayers = [];
        const failedPlayers = [];

        for (const playerName of playerNames) {
            // 检查玩家是否已在队伍中
            const currentTeam = this.getPlayerTeam(playerName);
            
            // 如果玩家已在目标队伍中
            if (currentTeam === teamName) {
                failedPlayers.push(`${playerName}(已在队伍中)`);
                continue;
            }
            
            // 如果玩家在其他队伍中
            if (currentTeam) {
                failedPlayers.push(`${playerName}(在队伍[${currentTeam}]中)`);
                continue;
            }

            // 如果队伍不存在，创建新队伍
            if (!this.teams.has(teamName)) {
                this.teams.set(teamName, {
                    members: [],
                    normalItems: [],
                    specialItems: []
                });
            }

            // 生成玩家唯一ID（基于玩家名和时间戳）
            const playerId = `player_${playerName}_${Date.now()}_${Math.random()}`;

            // 将玩家加入队伍
            const team = this.teams.get(teamName);
            team.members.push({ id: playerId, name: playerName });
            this.teams.set(teamName, team);
            
            // 记录玩家所属队伍
            this.playerTeam.set(playerName, teamName);
            
            successPlayers.push(playerName);
        }

        this.save();

        // 生成结果消息
        let message = '';
        if (successPlayers.length > 0) {
            message += `成功加入队伍 [${teamName}]：${successPlayers.join('、')}`;
        }
        if (failedPlayers.length > 0) {
            if (message) message += '\n';
            message += `加入失败：${failedPlayers.join('、')}`;
        }

        return { 
            success: successPlayers.length > 0, 
            message: message || '没有玩家成功加入队伍'
        };
    }

    // 展示队伍成员
    showTeamMembers(teamName) {
        if (!this.teams.has(teamName)) {
            return { success: false, message: `队伍 [${teamName}] 不存在` };
        }

        const team = this.teams.get(teamName);
        
        if (!team.members || team.members.length === 0) {
            return { success: true, message: `队伍 [${teamName}] 暂无成员` };
        }

        let memberList = `队伍 [${teamName}] 成员列表：\n`;
        memberList += `━━━━━━━━━━━━━━━━\n`;
        
        team.members.forEach((member, index) => {
            memberList += `${index + 1}. ${member.name}\n`;
        });
        
        memberList += `━━━━━━━━━━━━━━━━\n`;
        memberList += `共 ${team.members.length} 名成员`;

        return { success: true, message: memberList };
    }

    // 离队（使用玩家名）
    leaveTeamByName(playerName, teamName) {
        // 检查玩家是否在队伍中
        const currentTeam = this.getPlayerTeam(playerName);
        
        if (!currentTeam) {
            return { success: false, message: `玩家 ${playerName} 不在任何队伍中` };
        }
        
        if (currentTeam !== teamName) {
            return { success: false, message: `玩家 ${playerName} 不在队伍 [${teamName}] 中（当前在 [${currentTeam}]）` };
        }

        // 从队伍中移除玩家
        const team = this.teams.get(teamName);
        team.members = team.members.filter(m => m.name !== playerName);
        this.teams.set(teamName, team);
        
        // 移除玩家队伍映射
        this.playerTeam.delete(playerName);

        // 如果队伍无人且无物品，删除队伍
        const hasItems = (team.normalItems && team.normalItems.length > 0) || 
                        (team.specialItems && team.specialItems.length > 0);
        if (team.members.length === 0 && !hasItems) {
            this.teams.delete(teamName);
            this.save();
            return { success: true, message: `玩家 ${playerName} 已离开队伍 [${teamName}]，队伍已自动删除` };
        }

        this.save();
        return { success: true, message: `玩家 ${playerName} 已离开队伍 [${teamName}]` };
    }

    // 添加物品到队伍背包
    addItem(teamName, itemType, itemName, count = 1) {
        if (!this.teams.has(teamName)) {
            return { success: false, message: `队伍 [${teamName}] 不存在` };
        }

        // 验证物品类型
        if (itemType !== '普通物品' && itemType !== '特殊物品') {
            return { success: false, message: `物品类型必须是"普通物品"或"特殊物品"` };
        }

        // 验证数量
        const itemCount = parseInt(count);
        if (isNaN(itemCount) || itemCount <= 0) {
            return { success: false, message: `物品数量必须是正整数` };
        }

        const team = this.teams.get(teamName);
        const itemList = itemType === '特殊物品' ? team.specialItems : team.normalItems;

        // 查找是否已有该物品
        const existingItem = itemList.find(item => item.name === itemName);
        if (existingItem) {
            existingItem.count += itemCount;
        } else {
            itemList.push({ name: itemName, count: itemCount });
        }

        this.teams.set(teamName, team);
        this.save();

        const typeText = itemType === '特殊物品' ? '特殊物品' : '普通物品';
        return { 
            success: true, 
            message: `已将 ${itemName} x${itemCount} 添加到队伍 [${teamName}] 的${typeText}背包` 
        };
    }

    // 从队伍背包移除物品
    removeItem(teamName, itemType, itemName, count = 1) {
        if (!this.teams.has(teamName)) {
            return { success: false, message: `队伍 [${teamName}] 不存在` };
        }

        // 验证物品类型
        if (itemType !== '普通物品' && itemType !== '特殊物品') {
            return { success: false, message: `物品类型必须是"普通物品"或"特殊物品"` };
        }

        // 验证数量
        const itemCount = parseInt(count);
        if (isNaN(itemCount) || itemCount <= 0) {
            return { success: false, message: `物品数量必须是正整数` };
        }

        const team = this.teams.get(teamName);
        const itemList = itemType === '特殊物品' ? team.specialItems : team.normalItems;

        // 查找物品
        const existingItem = itemList.find(item => item.name === itemName);
        if (!existingItem) {
            const typeText = itemType === '特殊物品' ? '特殊物品' : '普通物品';
            return { success: false, message: `队伍 [${teamName}] 的${typeText}背包中没有 ${itemName}` };
        }

        // 检查数量是否足够
        if (existingItem.count < itemCount) {
            return { 
                success: false, 
                message: `队伍 [${teamName}] 的 ${itemName} 数量不足（当前: ${existingItem.count}, 需要: ${itemCount}）` 
            };
        }

        // 减少数量或移除物品
        existingItem.count -= itemCount;
        if (existingItem.count === 0) {
            const index = itemList.indexOf(existingItem);
            itemList.splice(index, 1);
        }

        this.teams.set(teamName, team);

        // 如果队伍无人且无物品，删除队伍
        const hasItems = (team.normalItems && team.normalItems.length > 0) || 
                        (team.specialItems && team.specialItems.length > 0);
        if (team.members.length === 0 && !hasItems) {
            this.teams.delete(teamName);
            this.save();
            const typeText = itemType === '特殊物品' ? '特殊物品' : '普通物品';
            return { 
                success: true, 
                message: `已从队伍 [${teamName}] 的${typeText}背包移除 ${itemName} x${itemCount}，队伍已自动删除` 
            };
        }

        this.save();
        const typeText = itemType === '特殊物品' ? '特殊物品' : '普通物品';
        return { 
            success: true, 
            message: `已从队伍 [${teamName}] 的${typeText}背包移除 ${itemName} x${itemCount}` 
        };
    }

    // 展示队伍背包
    showTeamItems(teamName, itemType) {
        if (!this.teams.has(teamName)) {
            return { success: false, message: `队伍 [${teamName}] 不存在` };
        }

        // 验证物品类型
        if (itemType !== '普通物品' && itemType !== '特殊物品') {
            return { success: false, message: `物品类型必须是"普通物品"或"特殊物品"` };
        }

        const team = this.teams.get(teamName);
        const itemList = itemType === '特殊物品' ? team.specialItems : team.normalItems;
        const typeText = itemType === '特殊物品' ? '特殊物品' : '普通物品';

        if (!itemList || itemList.length === 0) {
            return { success: true, message: `队伍 [${teamName}] 的${typeText}背包是空的` };
        }

        let itemListText = `队伍 [${teamName}] 的${typeText}背包：\n`;
        itemListText += `━━━━━━━━━━━━━━━━\n`;
        
        itemList.forEach((item, index) => {
            itemListText += `${index + 1}. ${item.name} x${item.count}\n`;
        });
        
        itemListText += `━━━━━━━━━━━━━━━━\n`;
        
        const totalCount = itemList.reduce((sum, item) => sum + item.count, 0);
        itemListText += `共 ${itemList.length} 种物品，总计 ${totalCount} 件`;

        return { success: true, message: itemListText };
    }

    // 展示所有队伍列表
    showAllTeams() {
        if (this.teams.size === 0) {
            return { success: true, message: `当前还没有任何队伍` };
        }

        let teamList = `━━━ 队伍列表（全局共享） ━━━\n`;
        let index = 1;
        
        for (let [teamName, team] of this.teams) {
            teamList += `\n${index}. [${teamName}]`;
            
            // 显示成员
            if (team.members.length > 0) {
                const memberNames = team.members.map(m => m.name).join('、');
                teamList += `\n   成员: ${memberNames}`;
            } else {
                teamList += `\n   成员: 无`;
            }
            
            // 显示普通物品数量
            const normalCount = team.normalItems ? team.normalItems.reduce((sum, item) => sum + item.count, 0) : 0;
            teamList += `\n   普通物品: ${normalCount}件`;
            
            // 显示特殊物品数量
            const specialCount = team.specialItems ? team.specialItems.reduce((sum, item) => sum + item.count, 0) : 0;
            teamList += `\n   特殊物品: ${specialCount}件`;
            teamList += `\n`;
            
            index++;
        }
        
        teamList += `\n总计: ${this.teams.size}个队伍`;
        teamList += `\n━━━━━━━━━━━━━━━━`;

        return { success: true, message: teamList };
    }

    // 删除队伍
    deleteTeam(teamName) {
        if (!this.teams.has(teamName)) {
            return { success: false, message: `队伍 [${teamName}] 不存在` };
        }

        const team = this.teams.get(teamName);
        
        // 移除所有成员的队伍映射
        team.members.forEach(m => {
            this.playerTeam.delete(m.name);
        });

        // 删除队伍
        this.teams.delete(teamName);
        
        this.save();
        return { success: true, message: `已删除队伍 [${teamName}]` };
    }
}

if (!seal.ext.find('小队背包系统')) {
    const ext = seal.ext.new('小队背包系统', 'Cyclop', '1.2.0');
    
    const cmdTeam = seal.ext.newCmdItemInfo();
    cmdTeam.name = '队伍';
    cmdTeam.help =
    '━━━━━ 小队背包系统使用说明 ━━━━━\n' +
    '【指令列表】（需群管理员权限）\n' +
    '.组队 <玩家1> [玩家2] [玩家3] : <队名>   批量将玩家加入指定队伍\n' +
    '.移出 <玩家名> <队名>         将玩家移出指定队伍\n' +
    '.添加 <队名> <物品类型> <物品名> [数量]   向队伍背包添加物品\n' +
    '  物品类型: 普通物品 或 特殊物品，数量默认为1\n' +
    '.移除 <队名> <物品类型> <物品名> [数量]   从队伍背包移除物品\n' +
    '  物品类型: 普通物品 或 特殊物品，数量默认为1\n' +
    '.队伍 列表                   查看所有队伍概况\n' +
    '.展示 <队名> <物品类型>       查看队伍指定类型的背包物品\n' +
    '.展示队员 <队名>             查看队伍成员列表\n' +
    '.队伍 删除 <队名>             删除指定队伍（需管理员）\n' +
    '\n【指令举例】\n' +
    '.组队 路人a 路人b 路人c : 冒险小队\n' +
    '.展示队员 冒险小队\n' +
    '.添加 冒险小队 特殊物品 海豹\n' +
    '.添加 冒险小队 普通物品 生命药水 100\n' +
    '.展示 冒险小队 特殊物品\n' +
    '.移除 冒险小队 普通物品 生命药水 50\n' +
    '.移出 路人a 冒险小队\n' +
    '\n【说明】\n' +
    '• 玩家只能加入一个队伍，已在目标队伍时不能重复加入\n' +
    '• 队伍不存在时自动创建，队伍无人且无物品时自动删除\n' +
    '• 物品分为普通物品和特殊物品两类，添加物品时自动累加数量\n' +
    '• 移除物品时会检查数量是否足够\n' +
    '• 组队和物品管理需要群管理员权限，查询功能所有人可用\n' +
    '• QQ群：群主、管理员可操作，其他平台：海豹管理员可操作，骰主在所有平台均可操作\n' +
    '• ⚠️ 数据全局共享，所有群可见\n' +
    '• 存储位置：海豹数据目录/extensions/小队背包系统/，文件格式：JSON，数据文件：teams_global、playerTeam_global\n' +
    '━━━━━━━━━━━━━━━━━━';
    cmdTeam.solve = (ctx, msg, cmdArgs) => {
        const manager = new TeamManager(ext);
        const val = cmdArgs.getArgN(1);

        switch (val) {
            case 'help': {
                const ret = seal.ext.newCmdExecuteResult(true);
                ret.showHelp = true;
                return ret;
            }

            case '列表':
            case 'list': {
                const result = manager.showAllTeams();
                seal.replyToSender(ctx, msg, result.message);
                return seal.ext.newCmdExecuteResult(true);
            }

            case '删除':
            case 'delete': {
                // 检查权限
                if (!isGroupAdmin(ctx, msg)) {
                    seal.replyToSender(ctx, msg, "只有群管理员才能删除队伍");
                    return seal.ext.newCmdExecuteResult(true);
                }

                const teamName = cmdArgs.getArgN(2);
                if (!teamName) {
                    seal.replyToSender(ctx, msg, "请指定要删除的队伍名称\n示例: .队伍 删除 冒险小队");
                    return seal.ext.newCmdExecuteResult(true);
                }

                const result = manager.deleteTeam(teamName);
                seal.replyToSender(ctx, msg, result.message);
                return seal.ext.newCmdExecuteResult(true);
            }

            default: {
                seal.replyToSender(ctx, msg, "未知指令，使用 .队伍 help 查看帮助");
                return seal.ext.newCmdExecuteResult(true);
            }
        }
    };

    // 组队指令
    const cmdJoin = seal.ext.newCmdItemInfo();
    cmdJoin.name = '组队';
    cmdJoin.help = '将玩家加入队伍\n用法: .组队 玩家1 [玩家2] [玩家3] : 队名';
    cmdJoin.solve = (ctx, msg, cmdArgs) => {
        // 检查权限
        if (!isGroupAdmin(ctx, msg)) {
            seal.replyToSender(ctx, msg, "只有群管理员才能组队");
            return seal.ext.newCmdExecuteResult(true);
        }

        // 获取完整参数
        const fullArgs = cmdArgs.args.join(' ');
        
        // 检查是否包含冒号分隔符
        if (!fullArgs.includes(':')) {
            seal.replyToSender(ctx, msg, "请使用正确的格式\n示例: .组队 路人a 路人b : 冒险小队");
            return seal.ext.newCmdExecuteResult(true);
        }

        // 按冒号分割
        const parts = fullArgs.split(':');
        if (parts.length !== 2) {
            seal.replyToSender(ctx, msg, "格式错误，请确保只有一个冒号\n示例: .组队 路人a 路人b : 冒险小队");
            return seal.ext.newCmdExecuteResult(true);
        }

        // 提取玩家名和队伍名
        const playerNamesStr = parts[0].trim();
        const teamName = parts[1].trim();

        if (!playerNamesStr || !teamName) {
            seal.replyToSender(ctx, msg, "玩家名和队伍名不能为空\n示例: .组队 路人a 路人b : 冒险小队");
            return seal.ext.newCmdExecuteResult(true);
        }

        // 按空格分割玩家名
        const playerNames = playerNamesStr.split(/\s+/).filter(name => name.length > 0);

        if (playerNames.length === 0) {
            seal.replyToSender(ctx, msg, "请至少指定一个玩家\n示例: .组队 路人a 路人b : 冒险小队");
            return seal.ext.newCmdExecuteResult(true);
        }

        const manager = new TeamManager(ext);
        const result = manager.joinTeamByNames(playerNames, teamName);
        
        seal.replyToSender(ctx, msg, result.message);
        return seal.ext.newCmdExecuteResult(true);
    };

    // 移出指令
    const cmdLeave = seal.ext.newCmdItemInfo();
    cmdLeave.name = '移出';
    cmdLeave.help = '将玩家移出队伍\n用法: .移出 玩家名 队名';
    cmdLeave.solve = (ctx, msg, cmdArgs) => {
        // 检查权限
        if (!isGroupAdmin(ctx, msg)) {
            seal.replyToSender(ctx, msg, "只有群管理员才能移出成员");
            return seal.ext.newCmdExecuteResult(true);
        }

        const playerName = cmdArgs.getArgN(1);
        const teamName = cmdArgs.getArgN(2);
        
        if (!playerName || !teamName) {
            seal.replyToSender(ctx, msg, "请指定玩家名和队伍名称\n示例: .移出 路人a 冒险小队");
            return seal.ext.newCmdExecuteResult(true);
        }

        const manager = new TeamManager(ext);
        const result = manager.leaveTeamByName(playerName, teamName);
        
        seal.replyToSender(ctx, msg, result.message);
        return seal.ext.newCmdExecuteResult(true);
    };

    // 添加物品指令
    const cmdAdd = seal.ext.newCmdItemInfo();
    cmdAdd.name = '添加';
    cmdAdd.help = '向队伍背包添加物品\n用法: .添加 队名 物品类型 物品名 [数量]\n物品类型: 普通物品 或 特殊物品';
    cmdAdd.solve = (ctx, msg, cmdArgs) => {
        // 检查权限
        if (!isGroupAdmin(ctx, msg)) {
            seal.replyToSender(ctx, msg, "只有群管理员才能添加物品");
            return seal.ext.newCmdExecuteResult(true);
        }

        const teamName = cmdArgs.getArgN(1);
        const itemType = cmdArgs.getArgN(2);
        const itemName = cmdArgs.getArgN(3);
        const count = cmdArgs.getArgN(4) || '1';

        if (!teamName || !itemType || !itemName) {
            seal.replyToSender(ctx, msg, "请指定队伍名称、物品类型和物品名\n示例: .添加 冒险小队 特殊物品 海豹 100");
            return seal.ext.newCmdExecuteResult(true);
        }

        const manager = new TeamManager(ext);
        const result = manager.addItem(teamName, itemType, itemName, count);
        
        seal.replyToSender(ctx, msg, result.message);
        return seal.ext.newCmdExecuteResult(true);
    };

    // 移除物品指令
    const cmdRemove = seal.ext.newCmdItemInfo();
    cmdRemove.name = '移除';
    cmdRemove.help = '从队伍背包移除物品\n用法: .移除 队名 物品类型 物品名 [数量]\n物品类型: 普通物品 或 特殊物品';
    cmdRemove.solve = (ctx, msg, cmdArgs) => {
        // 检查权限
        if (!isGroupAdmin(ctx, msg)) {
            seal.replyToSender(ctx, msg, "只有群管理员才能移除物品");
            return seal.ext.newCmdExecuteResult(true);
        }

        const teamName = cmdArgs.getArgN(1);
        const itemType = cmdArgs.getArgN(2);
        const itemName = cmdArgs.getArgN(3);
        const count = cmdArgs.getArgN(4) || '1';

        if (!teamName || !itemType || !itemName) {
            seal.replyToSender(ctx, msg, "请指定队伍名称、物品类型和物品名\n示例: .移除 冒险小队 普通物品 生命药水 50");
            return seal.ext.newCmdExecuteResult(true);
        }

        const manager = new TeamManager(ext);
        const result = manager.removeItem(teamName, itemType, itemName, count);
        
        seal.replyToSender(ctx, msg, result.message);
        return seal.ext.newCmdExecuteResult(true);
    };

    // 展示背包指令
    const cmdShow = seal.ext.newCmdItemInfo();
    cmdShow.name = '展示';
    cmdShow.help = '查看队伍背包物品\n用法: .展示 队名 物品类型\n物品类型: 普通物品 或 特殊物品';
    cmdShow.solve = (ctx, msg, cmdArgs) => {
        const teamName = cmdArgs.getArgN(1);
        const itemType = cmdArgs.getArgN(2);

        if (!teamName || !itemType) {
            seal.replyToSender(ctx, msg, "请指定队伍名称和物品类型\n示例: .展示 冒险小队 特殊物品");
            return seal.ext.newCmdExecuteResult(true);
        }

        const manager = new TeamManager(ext);
        const result = manager.showTeamItems(teamName, itemType);
        
        seal.replyToSender(ctx, msg, result.message);
        return seal.ext.newCmdExecuteResult(true);
    };

    // 展示队员指令
    const cmdShowMembers = seal.ext.newCmdItemInfo();
    cmdShowMembers.name = '展示队员';
    cmdShowMembers.help = '查看队伍成员列表\n用法: .展示队员 队名';
    cmdShowMembers.solve = (ctx, msg, cmdArgs) => {
        const teamName = cmdArgs.getArgN(1);

        if (!teamName) {
            seal.replyToSender(ctx, msg, "请指定队伍名称\n示例: .展示队员 冒险小队");
            return seal.ext.newCmdExecuteResult(true);
        }

        const manager = new TeamManager(ext);
        const result = manager.showTeamMembers(teamName);
        
        seal.replyToSender(ctx, msg, result.message);
        return seal.ext.newCmdExecuteResult(true);
    };

    // 注册所有命令
    ext.cmdMap['队伍'] = cmdTeam;
    ext.cmdMap['team'] = cmdTeam;
    ext.cmdMap['组队'] = cmdJoin;
    ext.cmdMap['移出'] = cmdLeave;
    ext.cmdMap['添加'] = cmdAdd;
    ext.cmdMap['移除'] = cmdRemove;
    ext.cmdMap['展示'] = cmdShow;
    ext.cmdMap['展示队员'] = cmdShowMembers;
    seal.ext.register(ext);
}