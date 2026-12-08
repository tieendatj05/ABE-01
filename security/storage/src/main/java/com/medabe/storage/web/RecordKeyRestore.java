package com.medabe.storage.web;

import com.medabe.storage.domain.MedicalRecord;
import com.medabe.storage.domain.Repos;
import java.time.Instant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/** Khoi phuc khoa boc cua mot ban ghi sau khi bi ghi de. Khong doc duoc noi dung; iv/ciphertext khong bao gio doi. */
@Service
public class RecordKeyRestore {
    /** Gia tri cua rewrappedBy khi khoa dang dung la ket qua mot lan khoi phuc (prevEnvelope luc do la ban HONG). */
    public static final String RESTORED = "khoi-phuc";

    private final Repos.Records records;
    private final ObjectMapper mapper;

    public RecordKeyRestore(Repos.Records records, ObjectMapper mapper) { this.records = records; this.mapper = mapper; }

    /** index 0 = phong bi ngay truoc lan boc lai gan nhat; 1 = khoa boc GOC dau tien. */
    public void restore(String id, int index) {
        MedicalRecord r = records.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "khong co ban ghi"));
        String next;
        if (index == 0) next = r.prevEnvelope;
        else if (index == 1 && r.origKeys != null) {
            ObjectNode env = (ObjectNode) mapper.readTree(r.envelope);
            mapper.readTree(r.origKeys).properties().forEach(e -> env.set(e.getKey(), e.getValue()));
            next = mapper.writeValueAsString(env);
        } else next = null;
        if (next == null || next.isBlank()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "KHONG_CO_PHIEN_BAN");
        r.prevEnvelope = r.envelope; r.envelope = next; r.rewrappedBy = RESTORED; r.updatedAt = Instant.now();
        records.save(r);
    }
}
