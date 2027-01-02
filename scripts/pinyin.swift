// Writes shared/pinyin.txt, which the search finds Chinese titles with (src/pinyin.ts, and core's Pinyin.kt):
//   swift scripts/pinyin.swift > shared/pinyin.txt        (on a Mac)
// A line for each syllable with the characters that are read so, then one with each traditional character and its
// simplified one. Both come from ICU, as macOS has it, whose data is Unicode's (notices/THIRD_PARTY_NOTICES.md). It's for
// the characters in use in China, Taiwan and Japan: those of GB 2312, Big5 and JIS X 0208.
import Foundation

/// Characters that are read in more ways than the one ICU gives, in what films and shows are called.
let also = """
ba 把 bai 百柏伯 bao 薄堡 bei 被背北 bi 秘 bian 便 bo 薄泊柏伯剥 bu 堡不 cai 采 can 参 cang 藏 cao 草 ceng 曾 cha 差查刹 chai 差 chan 单禅 chang 长场
chao 朝嘲 che 车 chen 称 cheng 称盛乘 chi 匙 chong 重种虫冲 chou 臭 chu 畜处 chuan 传 chui 椎 ci 差伺 cuan 攒 da 大打 dai 大 dan 弹单 dao 道倒 de 的地得 dei 得
deng 澄 di 的地 diao 调 ding 丁 dong 洞 dou 都斗 du 都度读 dui 堆 duo 度 e 阿恶 en 恩 fa 发 fan 番繁 fen 分 feng 冯 fo 佛 fou 否 fu 佛服 gai 盖 gang 钢 ge 葛
gei 给 geng 更 gong 供 gu 骨谷贾 gua 瓜 guan 冠观 guang 广 gui 龟鬼 ha 哈 hai 还海 han 汗 hang 行巷 hao 号好 he 和吓合 hei 黑 heng 横 hong 红 hu 和糊 hua 华划
huan 还 huang 晃 hui 会 huo 和 ji 给奇系纪几期 jia 家贾茄 jian 间见 jiang 降将强 jiao 觉校角教 jie 解结 jin 尽禁 jing 劲 ju 车据 jue 觉角 juan 卷圈 jun 龟 ka 卡
kan 看 ke 壳可 kong 空 kuai 会 kui 傀 la 落 lao 落 le 乐了 lei 累 li 里 lian 怜 liang 俩凉 liao 了 ling 令 liu 六 long 弄 lou 露 lu 六露绿 luo 落 lv 绿率 lve 掠
ma 吗 mai 埋 man 埋 mao 冒 mei 没 men 闷 meng 蒙 mi 秘 mo 没模万 mu 模 na 那 nan 难 ne 呢 nei 哪 ni 呢 ning 宁 nong 弄 nuo 娜 ou 区 pa 扒 pao 炮 pen 喷 pi 否 pian 便片
ping 屏 po 朴泊 pu 堡朴 qi 奇期 qia 卡 qian 浅干 qiang 强 qiao 壳 qie 茄 qin 亲 qing 亲 qiu 龟 qu 曲区 quan 圈 que 雀 ren 任 ruo 若 sai 塞色 san 散 sang 丧 se 塞色
sha 厦莎煞刹 shai 色 shan 单禅扇 shang 上 shao 少 she 折蛇 shen 参什沈 sheng 盛 shi 什石识似 shou 熟 shu 熟 shua 刷 shuai 率 shui 说 shuo 说数 si 似伺 su 宿 sui 遂
suo 莎 ta 拓他 tan 弹 tang 汤 tao 陶 ti 体 tiao 调 tong 同 tou 头 tu 吐 tun 囤 tuo 拓 wan 万 wei 尾尉 wen 文 wo 我 wu 恶 xi 系洗 xia 厦吓 xian 鲜见洗 xiang 降巷相
xiao 校削 xie 解血叶 xin 心 xing 行 xiu 宿臭 xu 畜 xue 血削 ya 雅 yan 燕 yao 要 ye 叶 yi 艾尾 yin 殷 ying 应 yu 尉谷 yuan 员 yue 乐 yun 员 za 扎 zai 载仔 zan 攒
zang 藏 zao 早 ze 择 zeng 曾 zha 扎查 zhai 择 zhan 占 zhang 长 zhao 朝着 zhe 折着 zhen 真 zheng 正挣 zhi 识只 zhong 重种中 zhou 轴 zhu 祝 zhuan 传转 zhui 椎 zhuo 着琢
zi 仔 zong 宗 zu 足 zuo 琢作
"""

func encoding(_ e: CFStringEncodings) -> String.Encoding { String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(CFStringEncoding(e.rawValue))) }
let inUse = [encoding(.EUC_CN), encoding(.big5), .shiftJIS]
let simplify = StringTransform("Hant-Hans")
/// Some of the simplified ones are so rare that they take two places in a string: then it stays as it is.
func simple(_ s: String) -> String {
  let it = s.applyingTransform(simplify, reverse: false)!
  return it.utf16.count == 1 ? it : s
}
/// Without its tone. Ü is V on a keyboard, and U to those who don't know that.
func typed(_ said: String) -> [String] {
  let umlaut = said.decomposedStringWithCanonicalMapping.unicodeScalars.contains("\u{308}")
  let plain = said.applyingTransform(.stripDiacritics, reverse: false)!.lowercased()
  return umlaut ? [plain.replacingOccurrences(of: "u", with: "v"), plain] : [plain]
}

var read: [String: Set<String>] = [:]
var pairs: [String] = []
for code in 0x4E00...0x9FFF {
  guard let scalar = Unicode.Scalar(code) else { continue }
  let c = String(Character(scalar))
  guard inUse.contains(where: { c.canBeConverted(to: $0) }) else { continue }
  let s = simple(c)
  if s != c { pairs.append(c + s) }
  guard let said = s.applyingTransform(.toLatin, reverse: false), said != s else { continue }
  for t in typed(said) where t.allSatisfy({ $0.isASCII && $0.isLetter }) { read[t, default: []].insert(s) }
}
var syllable = ""
for word in also.split(whereSeparator: { $0.isWhitespace }).map(String.init) {
  if word.first!.isASCII { syllable = word } else { for c in word { read[syllable, default: []].insert(String(c)) } }
}
for (syllable, all) in read.sorted(by: { $0.key < $1.key }) { print(syllable + " " + all.sorted().joined()) }
print("= " + pairs.joined(separator: ""))
