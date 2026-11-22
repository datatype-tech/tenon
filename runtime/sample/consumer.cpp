#include "tenon_runtime.h"

#include <iostream>

int main()
{
    const TenonRuntimeInfo* info = tenon_runtime_info();
    if (!info || tenon_runtime_initialize() != 0)
        return 1;

    std::cout << info->name << " ABI " << info->abi_version << '\n';
    tenon_runtime_shutdown();
    return 0;
}
