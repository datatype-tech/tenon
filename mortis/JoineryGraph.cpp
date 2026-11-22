#include "mortis/JoineryGraph.h"

#include <utility>

namespace tenon::mortis {
namespace {

bool fits(const JoineryGrain& grain, const JoineryShoulder& shoulder)
{
    if (grain.kind != shoulder.kind) {
        return false;
    }
    if (grain.kind == JoineryKind::AccelerationStructure) {
        return true;
    }
    if (shoulder.format != VK_FORMAT_UNDEFINED &&
        grain.format != shoulder.format) {
        return false;
    }
    if (shoulder.extent.width != 0 && shoulder.extent.height != 0 &&
        (grain.extent.width != shoulder.extent.width ||
         grain.extent.height != shoulder.extent.height)) {
        return false;
    }
    return (grain.usage & shoulder.required_usage) ==
           shoulder.required_usage;
}

} // namespace

int JoineryGraph::addResource(JoineryGrain grain)
{
    resources_.push_back(grain);
    return static_cast<int>(resources_.size()) - 1;
}

void JoineryGraph::addPass(std::string name, std::vector<JoineryPort> ports)
{
    passes_.push_back(JoineryPass{std::move(name), std::move(ports)});
}

JoineryFitting JoineryGraph::dryFit(std::string& message) const
{
    std::vector<int> producer(resources_.size(), -1);

    for (size_t pass_index = 0; pass_index < passes_.size(); ++pass_index) {
        const JoineryPass& pass = passes_[pass_index];
        for (const JoineryPort& port : pass.ports) {
            if (port.resource < 0 ||
                port.resource >= static_cast<int>(resources_.size())) {
                message = "pass '" + pass.name + "' references an unknown resource";
                return JoineryFitting::InvalidResource;
            }
            const JoineryGrain& grain =
                resources_[static_cast<size_t>(port.resource)];
            if (!fits(grain, port.shoulder)) {
                message = "grain does not fit shoulder at pass '" + pass.name + "'";
                return JoineryFitting::GrainMismatch;
            }
            if (port.role == JoineryRole::Tenon) {
                if (producer[static_cast<size_t>(port.resource)] != -1) {
                    message = "resource has more than one tenon at pass '" +
                              pass.name + "'";
                    return JoineryFitting::DuplicateTenon;
                }
                producer[static_cast<size_t>(port.resource)] =
                    static_cast<int>(pass_index);
            } else {
                if (producer[static_cast<size_t>(port.resource)] == -1) {
                    message = "mortise has no tenon at pass '" + pass.name + "'";
                    return JoineryFitting::MissingTenon;
                }
                if (producer[static_cast<size_t>(port.resource)] >=
                    static_cast<int>(pass_index)) {
                    message = "tenon is not earlier than its mortise at pass '" +
                              pass.name + "'";
                    return JoineryFitting::OrderViolation;
                }
            }
        }
    }
    message.clear();
    return JoineryFitting::Fitted;
}

} // namespace tenon::mortis
