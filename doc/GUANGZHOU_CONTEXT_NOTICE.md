# 广州外围建筑瓦片：用途与来源

本包来自 AirTwin Next 当前五山校区工作台使用的本地缓存：`guangzhou-context/manifest.json`（格式版本 2）和 `tiles/*.bin`（30 个）。它是五山校区周边的建筑可视化，不是广州全市底图，也不参与无线覆盖、建筑避障或航线规划计算。五山校区仿真建筑和基站是另外的项目数据。

解压后，将整个 `guangzhou-context` 文件夹放在 `AirTwin_Next/frontend/public/models/` 下面。正确路径为 `frontend/public/models/guangzhou-context/manifest.json` 和 `frontend/public/models/guangzhou-context/tiles/17_30.bin`。不要把瓦片上传到工作台的「导入区域」。

数据致谢：Xiao Xiang Zhu 等，[GlobalBuildingAtlas](https://github.com/zhu-xlab/GlobalBuildingAtlas)，[论文与归属信息](https://doi.org/10.5194/essd-17-6647-2025)。瓦片是项目从原建筑数据转换的局部可视化缓存，保留 `manifest.json` 内的来源与许可说明。源项目将 `GBA.LoD1` / `GBA.Polygon` 标为 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)，`GBA.ODbLPolygon` 另按 ODbL 提供。不要把 AirTwin 的代码许可证当成数据许可证；分发前确认用途与授权并保留本说明和署名。私有仓库也不免除数据许可要求。
