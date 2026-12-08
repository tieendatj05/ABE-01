package com.medabe.storage.web;

import java.util.HashSet;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;

/**
 * Luat chung cho moi lan BOC LAI khoa (ghi de header ABE). May chu khong co DEK nen khong biet khoa boc moi dung hay rac,
 * nhung ung dung chi boc lai khi policy DA LOI THOI: ghi de ma policy khong doi gi la khong co ly do chinh dang va bi tu choi.
 */
public final class RewrapRules {
    private RewrapRules() {}

    /** Hinh dang policy: tap cac nhanh, moi nhanh la tap thuoc tinh CO nhan epoch (khong phu thuoc thu tu, ngoac). */
    static Set<Set<String>> shape(String policy) {
        Set<Set<String>> out = new HashSet<>();
        for (String branch : (policy == null ? "" : policy).split("\\s+OR\\s+")) {
            Set<String> attrs = new HashSet<>();
            for (String a : branch.replaceAll("[()]", " ").trim().split("\\s+AND\\s+")) attrs.add(a.trim());
            out.add(attrs);
        }
        return out;
    }

    /** Chi duoc boc lai khi policy moi KHAC policy dang luu (nhan epoch doi, hoac policy cu duoc chuan hoa). */
    public static void requireStale(String oldPolicy, String newPolicy) {
        if (shape(oldPolicy).equals(shape(newPolicy))) throw new ResponseStatusException(HttpStatus.CONFLICT, "REWRAP_NOT_NEEDED");
    }

    /** Header ABE phai mang dung chuoi policy khai bao va co dung mot hang cho moi thuoc tinh trong policy. */
    public static void requireConsistent(String policy, JsonNode abe) {
        long leaves = shapeLeaves(policy);
        if (abe == null || !policy.equals(abe.path("policy").asString("")) || abe.path("rows").size() != leaves)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "HEADER_KHONG_KHOP_POLICY");
    }

    private static long shapeLeaves(String policy) {
        long n = 0;
        for (String branch : policy.split("\\s+OR\\s+")) n += branch.split("\\s+AND\\s+").length;
        return n;
    }
}
