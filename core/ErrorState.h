#pragma once

#include "tenon/TenonEngine.h"

namespace tenon {

void set_last_error(const char* message) noexcept;
const char* last_error() noexcept;
const char* result_string(TenonResult result) noexcept;

} // namespace tenon
