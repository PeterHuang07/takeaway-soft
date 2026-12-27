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
