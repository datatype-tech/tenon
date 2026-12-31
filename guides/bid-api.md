# Bid 标准库速查

在脚本里输入 `import("std.math").` 查看补全，按 F12 查看签名。
箭头左边是参数类型，右边是返回类型。Bid 调用时只写值。列表包含重载、常量及编译器提供的特殊调用。

由 [Bid 0.5.0 标准库函数签名表](https://github.com/datatype-tech/bid/blob/e3975ce475c93dc01b88645ce2457bebaa565bdb/docs/api.md) 整理。平台相关接口以 Linux 运行时为准。
各导出目标的可用能力还取决于运行库和宿主。

[数学、文件、线程、网络和原生接口](bid-platform.md)

## std · 错误状态

```text
result(expr) → {value, ok, error}
ok() → bool
error() → str
clear_error() → void
```

## std.io · 输入输出

```text
printf(str, ...) → void
read_line() → str
write(str) → bool
write_error(str) → bool
stdin() → stream
stdout() → stream
stderr() → stream
open(str, str) → stream
read(stream) → str
read_line(stream) → str
put(stream, str) → bool
write(stream, str) → bool
flush(stream) → bool
eof(stream) → bool
close(stream) → bool
```

## std.string · 字符串

```text
length(str) → num
bytes(str) → num
byte_at(str, num) → num
slice(str, num, num) → str
at(str, num) → str
codepoint(str, num) → num
from_codepoint(num) → str
hex(str) → str
from_hex(str) → str
find(str, str) → num
contains(str, str) → bool
starts_with(str, str) → bool
ends_with(str, str) → bool
concat(str, str) → str
replace(str, str, str) → str
repeat(str, num) → str
trim(str) → str
upper(str) → str
lower(str) → str
```

## std.json · JSON 值

```text
parse(str) → json
error_offset() → num
encode(json) → str
quote(str) → str
kind(json) → str
length(json) → num
get(json, str) → json
at(json, num) → json
key(json, num) → str
string(json) → str
number(json) → double
integer(json) → num
boolean(json) → bool
from_string(str) → json
from_number(double) → json
from_number(num) → json
from_integer(num) → json
from_bool(bool) → json
null() → json
array() → json
object() → json
append(json, json) → json
put(json, str, json) → json
```

## std.collections · 列表、映射与集合

```text
list() → list<str>
strings() → list<str>
numbers() → list<num>
doubles() → list<double>
bools() → list<bool>
map() → map<str,str>
set() → set<str>
length(list<str>) → num
clear(list<str>) → void
snapshot(list<str>) → list<str>
push(list<str>, str) → bool
get(list<str>, num) → str
set(list<str>, num, str) → bool
length(list<num>) → num
clear(list<num>) → void
snapshot(list<num>) → list<num>
push(list<num>, num) → bool
get(list<num>, num) → num
set(list<num>, num, num) → bool
length(list<double>) → num
clear(list<double>) → void
snapshot(list<double>) → list<double>
push(list<double>, double) → bool
get(list<double>, num) → double
set(list<double>, num, double) → bool
length(list<bool>) → num
clear(list<bool>) → void
snapshot(list<bool>) → list<bool>
push(list<bool>, bool) → bool
get(list<bool>, num) → bool
set(list<bool>, num, bool) → bool
length(map<str,str>) → num
clear(map<str,str>) → void
snapshot(map<str,str>) → map<str,str>
length(set<str>) → num
clear(set<str>) → void
snapshot(set<str>) → set<str>
put(map<str,str>, str, str) → bool
get(map<str,str>, str) → str
add(set<str>, str) → bool
has(map<str,str>, str) → bool
has(set<str>, str) → bool
remove(map<str,str>, str) → bool
remove(set<str>, str) → bool
key(map<str,str>, num) → str
key(set<str>, num) → str
```

## 文档许可

```text
MIT License

Copyright (c) 2026 datatype-tech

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
```
