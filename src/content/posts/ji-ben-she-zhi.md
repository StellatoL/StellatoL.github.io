---
title: "基本设置"
published: 2025-01-01
description: "记录 STM32 标准外设库中开启 GPIO 时钟与初始化输出引脚的代码片段，作为阅读电机控制前的基础。端口和引脚仍使用占位符，参数说明尚待补齐；当前没有完整接线与板上测试记录。"
tags:
  - "STM32"
  - "GPIO"
category: "STM32"
categoryPath:
  - "RM_PRIME"
  - "RM电控"
  - "学习记录"
  - "STM32"
draft: false
slug: ji-ben-she-zhi
updated: 2026-09-29
topics: [embedded]
status: growing
kind: note
aliases: []
resources: []
featured: false
---

本文使用 STM32 标准外设库片段说明 GPIO 时钟与初始化。`GPIOX`、`GPIO_Pin_x` 等仍是占位符，需结合具体芯片、端口与原理图替换；尚无板上测试记录。

# 1.开启时钟以及初始化GPIO口
---
## 开启时钟
```c
	RCC_APB2PeriphClockCmd(RCC_APB2Periph_GPIOX,ENABLE);
```
**具体代码解释：**
	因为GPIO挂载在APB2总线上，所以此函数是用于开启GPIO_x上的时钟信号

**参数：**
	1.*RCC_APB2Periph_GPIOx*
		其中，x代表数字，这个参数用于控制开启时钟的GPIO端口号
	2.*ENABLE*
		这个参数表示开启或关闭时钟，对应*ENABLE*和*DISABLE*

---
## 初始化GPIO口
```c
GPIO_InitTypeDef GPIO_InitStructure;

GPIO_InitStructure.GPIO_Mode = GPIO_Mode_Out_PP;
GPIO_InitStructure.GPIO_Pin = GPIO_Pin_x;
GPIO_InitStructure.GPIO_Speed = GPIO_Speed_50MHz;

GPIO_Init(GPIOX,&GPIO_InitStructure);
```
**具体代码解释：**

## 继续阅读

[返回嵌入式与控制专题](/topics/embedded/) · [上一篇](/posts/gpio/) · [下一篇](/posts/dian-ji-qu-dong/)
