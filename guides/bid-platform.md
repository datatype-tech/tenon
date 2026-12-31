# Bid 数学和系统接口

在脚本里输入 `import("std.math").` 查看补全，按 F12 查看签名。
箭头左边是参数类型，右边是返回类型。Bid 调用时只写值。列表包含重载、常量及编译器提供的特殊调用。

由 [Bid 0.5.0 标准库函数签名表](https://github.com/datatype-tech/bid/blob/e3975ce475c93dc01b88645ce2457bebaa565bdb/docs/api.md) 整理。平台相关接口以 Linux 运行时为准。
各导出目标的可用能力还取决于运行库和宿主。

[基础类型、字符串、JSON 和集合](bid-api.md)

## std.math · 数学运算

```text
pi → double
PI → double
e → double
E → double
sqrt(数值) → double
floor(数值) → double
ceil(数值) → double
round(数值) → double
trunc(数值) → double
sin(数值) → double
cos(数值) → double
tan(数值) → double
log(数值) → double
exp(数值) → double
pow(数值, 数值) → double
abs(num) → num
min(num, num) → num
max(num, num) → num
abs(数值) → double
min(数值, 数值) → double
max(数值, 数值) → double
finite(数值) → bool
```

## std.test · 断言和测试

```text
assert(bool, str) → void
register(str, () => bool) → void
report() → num
run() → num
```

## std.fs · 文件系统

```text
read(str) → str
write(str, str) → bool
append(str, str) → bool
exists(str) → bool
is_dir(str) → bool
list(str) → list<str>
mkdir(str) → bool
remove(str) → bool
rename(str, str) → bool
cwd() → str
```

## std.path · 路径

```text
join(str, str) → str
normalize(str) → str
basename(str) → str
dirname(str) → str
is_absolute(str) → bool
```

## std.time · 时间

```text
now() → double
monotonic() → double
elapsed(数值) → double
duration(数值, 数值) → double
sleep(数值) → bool
```

## std.random · 随机数

```text
seed(num) → void
next() → num
range(num, num) → num
unit() → double
secure_hex(num) → str
```

## std.process · 参数、环境与子进程

```text
argc() → num
arg(num) → str
args() → list<str>
env(str) → str
run(str, list<str>) → num
```

## std.thread · 工作线程

```text
spawn(() => num) → task
join(task) → num
ready(task) → bool
```

## std.atomic · 原子整数

```text
create(num) → atomic
load(atomic) → num
store(atomic, num) → void
add(atomic, num) → num
exchange(atomic, num) → num
```

## std.net · 同步与异步 TCP

```text
listen(str, num) → socket
connect(str, num) → socket
accept(socket) → socket
port(socket) → num
address(socket) → str
send(socket, str) → bool
receive(socket, num) → str
close(socket) → bool
connect_async(str, num) → future<socket>
accept_async(socket) → future<socket>
receive_async(socket, num) → future<str>
send_async(socket, str) → future<bool>
poll(future<socket>) → bool
cancel(future<socket>) → bool
await(future<socket>) → socket
poll(future<str>) → bool
cancel(future<str>) → bool
await(future<str>) → str
poll(future<bool>) → bool
cancel(future<bool>) → bool
await(future<bool>) → bool
```

## std.ffi · 动态库

```text
open(str) → library
process() → library
has(library, str) → bool
close(library) → bool
call_i32(library, str, num) → num
call_i32_0(library, str) → num
call_double(library, str, double) → double
call_double2(library, str, double, double) → double
call_size(library, str, str) → num
call_text(library, str, str) → num
```

## std.native · 编译期原生调用

```text
call(symbol, signature, ...) → 按签名返回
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
