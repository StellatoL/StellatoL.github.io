---
title: "C语言数组作业"
published: 2025-01-01
description: "整理数组求和、字符串反转及最大最小元素查找的 C语言练习，帮助把循环操作落实到连续存储的数据上。保留原始代码供逐题比较；数组长度、输入范围等边界尚未完成统一验证。"
tags:
  - "基础语法"
  - "C语言"
category: "C语言"
categoryPath:
  - "RM_PRIME"
  - "RM算法"
  - "作业文件"
  - "C语言"
draft: false
slug: c-yu-yan-shu-zuo-ye
updated: 2026-09-29
topics: [c-programming]
status: growing
kind: note
aliases: []
resources: []
featured: false
---

这组练习把循环应用于数组与字符串。原始代码尚未统一复测，阅读时重点检查数组长度、索引边界以及输入是否满足题目约束。

---
# 题目一：计算总和

## 程序如下：

```c
#include <stdio.h>
int main(void)
{
    int n,sum=0;
    scanf("%d",&n);
    int num[n];
    for (int i=0;i<n;i++)
    {
        scanf("%d",&num[i]);
        sum += num[i];
    }
    printf("%d",sum);
}
```
---
<!--more-->

# 题目二：反转字符串

## 程序如下：

```c
#include <stdio.h>
#include <string.h>
int main(void)
{
	char str[99];
	scanf("%s",str);
	int len = strlen(str);
	for (int i=0;i<len;i++)
		printf("%c",str[len-i-1]);
}
```
---
# 题目三：最大最小元素

## 程序如下：

```c
#include <stdio.h>
int main(void)
{
    int n,max;
    scanf("%d",&n);
    int num[n];
    for (int i=0;i<n;i++)
        scanf("%d",&num[i]);
    int min=max=num[0];
    for (int i=0;i<n;i++)
    {
        if (num[i]>max)
            max = num[i];
        if (num[i]<min)
            min = num[i];
    }
    printf("min=%d,max=%d",min,max);
}
```

## 继续阅读

[返回C语言专题](/topics/c-programming/) · [上一篇](/posts/xun-huan-yu-pan-duan/) · [下一篇](/posts/c-yu-yan-han-shu-zuo-ye/)
