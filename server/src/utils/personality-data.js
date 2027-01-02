'use strict'
// 性格测试主题题库（服务端维护，后台可启停/轮换上线）
// 设计原则：只测日常相处偏好，不做临床诊断、不给人格贴优劣标签；每题选项映射到 0~100 的双极坐标轴。
const THEMES = [
  {
    code: 'communication',
    title: '沟通与表达',
    subtitle: '聊聊彼此怎么说话、怎么听',
    description: '通过日常沟通场景了解表达与倾听习惯，帮助约会时更自在地交流。仅作相处参考，不构成心理评估。',
    active: 1,
    axes: [
      { key: 'expression', label: '表达方式', low: '温和委婉', high: '直接坦诚' },
      { key: 'listening', label: '交流节奏', low: '先说想法', high: '先听对方' }
    ],
    questions: [
      { id: 'c1', text: '约见时聊到彼此不太认同的话题，你通常？', options: [
        { key: 'a', label: '先顺着聊，找个轻松角度带过', scores: { expression: 20 } },
        { key: 'b', label: '温和说出自己的看法，也问问对方', scores: { expression: 55, listening: 65 } },
        { key: 'c', label: '直接表达观点，希望把话说透', scores: { expression: 90 } }
      ] },
      { id: 'c2', text: '对方安排周末见面，你更希望提前？', options: [
        { key: 'a', label: '先听 TA 的提议，再补充想法', scores: { listening: 90 } },
        { key: 'b', label: '一起商量，边聊边定', scores: { listening: 50 } },
        { key: 'c', label: '先说出自己方便的时间与偏好', scores: { listening: 15 } }
      ] },
      { id: 'c3', text: '发消息时，你更习惯？', options: [
        { key: 'a', label: '斟酌措辞，尽量让对方舒服', scores: { expression: 20 } },
        { key: 'b', label: '如实说，语气平和', scores: { expression: 55 } },
        { key: 'c', label: '想到什么就直说，少绕弯', scores: { expression: 90 } }
      ] },
      { id: 'c4', text: '第一次认真聊未来规划，你倾向？', options: [
        { key: 'a', label: '先了解对方怎么想，再谈自己', scores: { listening: 90 } },
        { key: 'b', label: '轮流分享，边听边聊', scores: { listening: 55 } },
        { key: 'c', label: '先亮出自己的计划与节奏', scores: { listening: 15 } }
      ] }
    ]
  },
  {
    code: 'conflict',
    title: '分歧与边界',
    subtitle: '观点不同时怎么相处',
    description: '了解处理分歧与保留个人空间的方式，帮助红娘与双方在见面前对齐沟通预期。仅作相处参考。',
    active: 0,
    axes: [
      { key: 'conflict_style', label: '分歧处理', low: '冷静后再谈', high: '当场说清' },
      { key: 'boundary', label: '相处空间', low: '喜欢一起安排', high: '保留各自节奏' }
    ],
    questions: [
      { id: 'f1', text: '约会安排出现临时变动，你更希望？', options: [
        { key: 'a', label: '先各自冷静一下，晚点再沟通', scores: { conflict_style: 15 } },
        { key: 'b', label: '当下简短确认，之后再细聊', scores: { conflict_style: 55 } },
        { key: 'c', label: '立刻把感受和方案说清楚', scores: { conflict_style: 90 } }
      ] },
      { id: 'f2', text: '周末没有见面的空档，你更偏向？', options: [
        { key: 'a', label: '尽量留出整块时间一起过', scores: { boundary: 15 } },
        { key: 'b', label: '一半一起、一半各自安排', scores: { boundary: 55 } },
        { key: 'c', label: '各自有事更自在，提前约好下一次', scores: { boundary: 90 } }
      ] },
      { id: 'f3', text: '彼此对某件事看法不同时，你通常会？', options: [
        { key: 'a', label: '先缓一缓，整理好再聊', scores: { conflict_style: 15 } },
        { key: 'b', label: '找双方都舒服的时机聊', scores: { conflict_style: 55 } },
        { key: 'c', label: '趁还在现场就把分歧聊明白', scores: { conflict_style: 90 } }
      ] },
      { id: 'f4', text: '交往中你更看重？', options: [
        { key: 'a', label: '行程与决定尽量同步商量', scores: { boundary: 15 } },
        { key: 'b', label: '大事一起定，小事各自做主', scores: { boundary: 55 } },
        { key: 'c', label: '保留各自独立的安排与朋友圈', scores: { boundary: 90 } }
      ] }
    ]
  },
  {
    code: 'rhythm',
    title: '生活节律',
    subtitle: '节奏与社交偏好',
    description: '了解日常作息、出行与社交偏好，为约见安排与长期相处节奏提供客观参考。仅作相处参考。',
    active: 0,
    axes: [
      { key: 'pace', label: '生活节奏', low: '稳定规律', high: '灵活随性' },
      { key: 'social', label: '社交偏好', low: '偏爱安静', high: '喜欢热闹' }
    ],
    questions: [
      { id: 'r1', text: '理想的周末更像？', options: [
        { key: 'a', label: '固定作息，按计划做饭、散步、休息', scores: { pace: 15 } },
        { key: 'b', label: '有安排但留白，看心情调整', scores: { pace: 55 } },
        { key: 'c', label: '临时起意去哪儿都行', scores: { pace: 90 } }
      ] },
      { id: 'r2', text: '认识新朋友或参加聚会时，你更？', options: [
        { key: 'a', label: '人少安静相处更放松', scores: { social: 15 } },
        { key: 'b', label: '小聚可以，人多需要缓一缓', scores: { social: 55 } },
        { key: 'c', label: '人多热闹反而更尽兴', scores: { social: 90 } }
      ] },
      { id: 'r3', text: '旅行时你更倾向？', options: [
        { key: 'a', label: '提前排好行程，按表走', scores: { pace: 15 } },
        { key: 'b', label: '定好大方向，细节随性', scores: { pace: 55 } },
        { key: 'c', label: '不设行程，到当地再看', scores: { pace: 90 } }
      ] },
      { id: 'r4', text: '忙碌一天后，你更想？', options: [
        { key: 'a', label: '回家安静待着，二人小范围就好', scores: { social: 15 } },
        { key: 'b', label: '看心情，偶尔约饭偶尔独处', scores: { social: 55 } },
        { key: 'c', label: '约朋友吃饭聊天，充电', scores: { social: 90 } }
      ] }
    ]
  }
]

module.exports = { THEMES }
