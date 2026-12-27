#ifndef TENON_INDEXED_HPP
#define TENON_INDEXED_HPP
#include "../vector.hpp"
#include <memory>
#include <map>
#include <vector>
using tenon::V;

struct Matrix {
    V rows[3], origin;
    V apply(V v) const {
        return V{dot(rows[0], v), dot(rows[1], v), dot(rows[2], v)} + origin;
    }
};

struct ModelVertex {
    V position, normal, previous;
    double u, v, u1, v1;
    bool present, animated;
};
struct Face {
    unsigned a, b, c;
    bool present;
};

struct Cluster {
    V center;
    double radius, error;
    unsigned first_child=0, second_child=0;
    std::vector<Face> faces;
};

struct Part {
    bool animated=false;
    unsigned leaves=0;
    std::vector<Cluster> nodes;
};

struct IndexedMesh {
    std::unique_ptr<ModelVertex[]> vertices;
    std::unique_ptr<Face[]> faces;
    unsigned vertex_count, face_count, transforms;
    Matrix matrices[3];
    int64_t token;
    std::map<std::pair<unsigned,unsigned>, Part> parts;
    std::vector<Face> selected;
};


namespace tenon {
double simplify(const ModelVertex* vertices, std::vector<Face>& faces);
const Face* select(Frame* frame, IndexedMesh& mesh, unsigned first, unsigned& count);
}
#endif
