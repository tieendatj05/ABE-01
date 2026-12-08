package com.medabe.storage.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** Su co: nhieu dau hieu cung loai + cung doi tuong duoc gom lai. */
@Entity
@Table(name = "agent_incidents")
public class AgentIncident {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) public Long id;
    public Instant createdAt;
    public Instant updatedAt;
    public String kind;
    @Column(length = 300) public String subject;     // IP, tai khoan, header... bi anh huong
    @Column(length = 300) public String suspect;     // tai khoan bi nghi la nguoi gay ra (neu biet)
    @Column(length = 300) public String param;       // thong tin phu de thuc thi chinh xac (vd moc thoi gian phien ban)
    public String severity;
    public String status;                            // MO | DONG
    public int hits;
    @Column(length = 500) public String title;
    @JdbcTypeCode(SqlTypes.LONGVARCHAR) @Column(length = 8000) public String evidence;
    @JdbcTypeCode(SqlTypes.LONGVARCHAR) @Column(length = 8000) public String analysis;
    public String analysisBy;
}
