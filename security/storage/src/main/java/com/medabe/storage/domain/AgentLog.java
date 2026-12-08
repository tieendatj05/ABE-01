package com.medabe.storage.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** Nhat ky tung thao tac cua cac agent: lam gi, duoc phep hay bi tu choi, ai phe duyet; voi AI: cau lenh, dau ra, token. */
@Entity
@Table(name = "agent_log", indexes = @Index(columnList = "agent,action,ts"))
public class AgentLog {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) public Long id;
    public Instant ts;
    public String agent;
    public String action;
    @Column(length = 300) public String target;
    public String decision;                 // CHO_PHEP | TU_CHOI | LOI
    @Column(length = 1000) public String detail;
    public String actor;                    // nguoi phe duyet, hoac "tu-dong"
    public Long incidentId;
    public String model;
    public int tokensIn;
    public int tokensOut;
    public long latencyMs;
    @JdbcTypeCode(SqlTypes.LONGVARCHAR) @Column(length = 20000) public String promptText;
    @JdbcTypeCode(SqlTypes.LONGVARCHAR) @Column(length = 20000) public String outputText;
}
