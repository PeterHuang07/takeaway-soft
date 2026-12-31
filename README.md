# 校园顺路代取

微信小程序。用户可以填写代取信息或用一句话生成草稿，核对后手动发单。接单人标记取餐，发单人确认收餐。

## 首次运行

在项目根目录执行以下命令。已有配置会保留。

```sh
cp -n project.config.example.json project.config.json
cp -n config/index.example.js config/index.js
node --test tests/*.test.js
```

使用微信开发者工具导入根目录。需要真机预览时，在本地 project.config.json 填写团队 AppID 并确认开发权限。两份本地配置均已忽略，共享设置变动请同步更新示例并去除真实标识。

默认 USE_MOCK 和 MOCK_DRAFT 均为 true，数据不会跨设备同步。云端订单部署、TeleAgent 正式接口和三机验收待验证。密钥只放云端环境变量。

## 三人协作

每项任务建一个 Issue，写负责人、复现步骤与验收条件。更新 main 后新建分支，提交后发起 Pull Request，附测试结果，请另一人检查后合并。

- 前端 pages、components、services。验收手动发单、状态刷新和错误提示。
- 订单 cloudfunctions/orders。先核实测试环境和部署，再用三台手机验证同一单只有一人接到。
- 助手 cloudfunctions/agent。先验证 ping，再测试缺项追问、过期时间与草稿确认。助手不得自动发单。

## 配送追踪联调

模拟模式下取餐后打开详情，预计时间固定为取餐后 10 分钟，仅用于界面演示。真实联调需在测试环境部署新版 orders，禁止客户端直读写 orders，确认小程序定位权限、隐私声明和用户授权流程后再将 USE_MOCK 改为 false。检查历史查询所需索引（pickupPoint、dropoffPoint、status、completedAt 降序）。

用两个账号发单、接单并取餐，接单人在详情开启共享，双方保持页面可见。发单人应看到约百米范围圆圈，退出共享或完成后刷新应消失。断网模拟超过 45 秒后位置应不可读。异常断线可能留下最后一点，正式上线前需增加定时清理并核实日志脱敏。未接入外卖平台骑手数据。

预测在同路线最近 50 笔已完成订单中选择取餐时刻最相近的最多 7 笔，至少 5 笔有效数据才显示。取餐至确认用时包含用户延迟确认，尚未验证误差。查询失败也会显示暂无预测。
